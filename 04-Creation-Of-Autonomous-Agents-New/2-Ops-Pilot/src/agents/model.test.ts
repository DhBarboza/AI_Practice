import assert from "node:assert/strict";
import test from "node:test";
import { RunnableLambda } from "@langchain/core/runnables";
import { z } from "zod";
import {
  createModel,
  createResilientRunnable,
  getOpenRouterModelConfig,
  getOpenRouterModelPairConfig,
  ModelUnavailableError,
  ModelInvocationError,
  openRouterBaseUrl,
  runWithModelTelemetry,
  withModelNode,
} from "./model.js";

test("OpenRouter model configuration uses the selected model and zero temperature", () => {
  assert.deepEqual(
    getOpenRouterModelConfig({
      OPENROUTER_API_KEY: " test-key ",
      OPENROUTER_MODEL: " test-model ",
    }),
    {
      apiKey: "test-key",
      model: "test-model",
      temperature: 0,
      modelKwargs: { provider: { sort: "latency" } },
      configuration: { baseURL: openRouterBaseUrl },
    },
  );
});

test("missing OpenRouter configuration fails without exposing key material", () => {
  assert.throws(
    () => getOpenRouterModelConfig({ OPENROUTER_API_KEY: "private-token" }),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes("OPENROUTER_MODEL") &&
      !error.message.includes("private-token"),
  );
  assert.throws(
    () => getOpenRouterModelConfig({ OPENROUTER_MODEL: "model" }),
    /OPENROUTER_API_KEY/,
  );
});

test("OpenRouter fallback configuration is optional and shares primary credentials", () => {
  const primaryOnly = getOpenRouterModelPairConfig({
    OPENROUTER_API_KEY: "shared-key",
    OPENROUTER_MODEL: "primary-model",
  });
  assert.equal(primaryOnly.primary.model, "primary-model");
  assert.equal(primaryOnly.fallback, undefined);

  const withFallback = getOpenRouterModelPairConfig({
    OPENROUTER_API_KEY: "shared-key",
    OPENROUTER_MODEL: "primary-model",
    OPENROUTER_MODEL_FALLBACK: " reserve-model ",
  });
  assert.equal(withFallback.primary.model, "primary-model");
  assert.equal(withFallback.fallback?.model, "reserve-model");
  assert.equal(withFallback.fallback?.apiKey, "shared-key");
  assert.throws(
    () =>
      getOpenRouterModelPairConfig({
        OPENROUTER_API_KEY: "shared-key",
        OPENROUTER_MODEL: "primary-model",
        OPENROUTER_MODEL_FALLBACK: " ",
      }),
    /OPENROUTER_MODEL_FALLBACK/,
  );
});

test("model factory preserves plain and structured-output chat callers", () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.OPENROUTER_MODEL,
    fallback: process.env.OPENROUTER_MODEL_FALLBACK,
  };
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "primary-model";
  process.env.OPENROUTER_MODEL_FALLBACK = "reserve-model";

  try {
    const model = createModel();
    assert.equal(typeof model.invoke, "function");
    assert.equal(typeof model.bindTools([], {}).invoke, "function");
    assert.equal(
      typeof model.withStructuredOutput(
        z.object({ route: z.string() }),
      ).invoke,
      "function",
    );
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous.apiKey;
    if (previous.model === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = previous.model;
    if (previous.fallback === undefined) {
      delete process.env.OPENROUTER_MODEL_FALLBACK;
    } else {
      process.env.OPENROUTER_MODEL_FALLBACK = previous.fallback;
    }
  }
});

test("resilient runnable uses the primary without activating the reserve", async () => {
  let primaryCalls = 0;
  let reserveCalls = 0;
  const primary = RunnableLambda.from(async (input: string) => {
    primaryCalls += 1;
    return `primary: ${input}`;
  });
  const reserve = RunnableLambda.from(async (input: string) => {
    reserveCalls += 1;
    return `reserve: ${input}`;
  });

  const { result, telemetry } = await runWithModelTelemetry(() =>
    createResilientRunnable(primary, reserve, {
      primaryModel: "primary",
      fallbackModel: "reserve",
    }).invoke("request"),
  );

  assert.equal(result, "primary: request");
  assert.equal(primaryCalls, 1);
  assert.equal(reserveCalls, 0);
  assert.equal(telemetry.modelUsed, "primary");
  assert.deepEqual(telemetry.fallbackEvents, []);
});

test("resilient runnable retries transient primary failures before reserve", async () => {
  let primaryCalls = 0;
  let reserveCalls = 0;
  const primary = RunnableLambda.from(async (input: string) => {
    primaryCalls += 1;
    if (primaryCalls === 1) {
      throw Object.assign(new Error("temporary provider failure"), {
        status: 503,
      });
    }
    return `primary: ${input}`;
  });
  const reserve = RunnableLambda.from(async (input: string) => {
    reserveCalls += 1;
    return `reserve: ${input}`;
  });

  const result = await createResilientRunnable(primary, reserve, {
    primaryModel: "primary",
    fallbackModel: "reserve",
  }).invoke("request");

  assert.equal(result, "primary: request");
  assert.equal(primaryCalls, 2);
  assert.equal(reserveCalls, 0);
});

test("resilient runnable uses the reserve once after three transient primary failures", async () => {
  let primaryCalls = 0;
  let reserveCalls = 0;
  const primary = RunnableLambda.from(async () => {
    primaryCalls += 1;
    throw Object.assign(new Error("temporary provider failure"), {
      status: 503,
    });
  });
  const reserve = RunnableLambda.from(async (input: string) => {
    reserveCalls += 1;
    return `reserve: ${input}`;
  });

  const { result, telemetry } = await runWithModelTelemetry(() =>
    withModelNode("react", () =>
      createResilientRunnable(primary, reserve, {
        primaryModel: "primary",
        fallbackModel: "reserve",
      }).invoke("request"),
    ),
  );

  assert.equal(result, "reserve: request");
  assert.equal(primaryCalls, 3);
  assert.equal(reserveCalls, 1);
  assert.equal(telemetry.modelUsed, "reserve");
  assert.deepEqual(telemetry.fallbackEvents, [
    {
      node: "react",
      type: "fallback",
      primaryModel: "primary",
      fallbackModel: "reserve",
      failureCategory: "primary_exhausted",
    },
  ]);
});

test("resilient runnable reports total outage without a reserve and skips permanent failures", async () => {
  let unavailableCalls = 0;
  let unavailableReserveCalls = 0;
  const unavailablePrimary = RunnableLambda.from(async () => {
    unavailableCalls += 1;
    throw Object.assign(new Error("temporary provider failure"), {
      status: 503,
    });
  });
  const unavailable = createResilientRunnable(
    unavailablePrimary,
    undefined,
    { primaryModel: "primary" },
  );
  await assert.rejects(
    unavailable.invoke("request"),
    (error: unknown) =>
      error instanceof ModelUnavailableError && error.trace.length === 0,
  );
  assert.equal(unavailableCalls, 3);

  let permanentCalls = 0;
  let reserveCalls = 0;
  const permanentError = new Error("invalid request");
  const permanentPrimary = RunnableLambda.from(async () => {
    permanentCalls += 1;
    throw permanentError;
  });
  const reserve = RunnableLambda.from(async () => {
    reserveCalls += 1;
    return "reserve";
  });

  await assert.rejects(
    createResilientRunnable(permanentPrimary, reserve, {
      primaryModel: "primary",
      fallbackModel: "reserve",
    }).invoke("request"),
    (error: unknown) =>
      error instanceof ModelInvocationError &&
      !error.message.includes(permanentError.message),
  );
  assert.equal(permanentCalls, 1);
  assert.equal(reserveCalls, 0);
});

test("resilient runnable reports sanitized diagnostics when both models fail", async () => {
  let primaryCalls = 0;
  let reserveCalls = 0;
  const primary = RunnableLambda.from(async () => {
    primaryCalls += 1;
    throw Object.assign(new Error("private primary response"), {
      status: 503,
    });
  });
  const reserve = RunnableLambda.from(async () => {
    reserveCalls += 1;
    throw Object.assign(new Error("private reserve response"), {
      status: 503,
    });
  });

  await assert.rejects(
    runWithModelTelemetry(() =>
      withModelNode("react", () =>
        createResilientRunnable(primary, reserve, {
          primaryModel: "primary",
          fallbackModel: "reserve",
        }).invoke("request"),
      ),
    ),
    (error: unknown) => {
      if (!(error instanceof ModelUnavailableError)) return false;
      assert.deepEqual(error.trace, [
        {
          node: "react",
          type: "fallback",
          primaryModel: "primary",
          fallbackModel: "reserve",
          failureCategory: "primary_exhausted",
        },
      ]);
      assert.doesNotMatch(error.message, /private/);
      return true;
    },
  );
  assert.equal(primaryCalls, 3);
  assert.equal(reserveCalls, 1);
});
