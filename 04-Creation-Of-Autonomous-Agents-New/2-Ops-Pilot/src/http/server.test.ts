import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { RunnableLambda } from "@langchain/core/runnables";
import {
  aggregateContextMetrics,
  emptyContextMetrics,
  estimateTokens,
} from "../context/tokens.js";
import {
  FallbackTraceEventSchema,
} from "../agents/types.js";
import type { FallbackTraceEvent } from "../agents/types.js";
import {
  createResilientRunnable,
  ModelUnavailableError,
} from "../agents/model.js";
import { createApp } from "./server.js";
import type { ReasoningStrategy, TraceEvent } from "../agents/types.js";
import type { ChatServerOptions } from "./server.js";
import { createOpsTools } from "../agents/tools.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import type { ApprovalStore } from "../store/approval-store.js";
import type { ConversationStore } from "../store/conversation-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import type { MemoryStore } from "../memory/memory-store.js";
import { createLearningReflector } from "../memory/learning-reflector.js";
import { createPlanAndExecuteStrategy } from "../agents/plan-and-execute.js";
import { createLogger } from "../obs/logger.js";
import type { EventLogger } from "../obs/logger.js";
import type { RequestStore } from "../store/request-store.js";
import { SqliteRequestStore } from "../store/sqlite-request-store.js";

type TestChatServerOptions = Omit<
  ChatServerOptions,
  "approvalStore" | "conversationStore" | "memoryStore" | "requestStore" | "logger"
> & {
  approvalStore?: ApprovalStore;
  conversationStore?: ConversationStore;
  memoryStore?: MemoryStore;
  requestStore?: RequestStore;
  logger?: EventLogger;
};

function fakeStrategy(
  name: string,
  run: ReasoningStrategy["run"] = async () => ({
    answer: `${name} answer`,
    trace: [{ node: name, type: "answer", content: `${name} answer` }],
    metrics: { llmCalls: 1, latencyMs: 2, ...emptyContextMetrics() },
  }),
): ReasoningStrategy {
  return {
    name,
    async run(input) {
      const result = await run(input);
      return {
        ...result,
        metrics: {
          ...result.metrics,
          modelUsed: result.metrics.modelUsed ?? "test-model",
        },
      };
    },
  };
}

async function withServer(
  options: TestChatServerOptions,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const conversationStore =
    options.conversationStore ?? new SqliteConversationStore(":memory:");
  const requestStore =
    options.requestStore ?? new SqliteRequestStore(":memory:");
  const approvalStore =
    options.approvalStore ?? new SqliteOpsStore(":memory:");
  const memoryStore = options.memoryStore ?? {
    async remember() {},
    async recall() {
      return [];
    },
    async forget() {
      return false;
    },
  };
  const server = createServer(
    createApp({
      ...options,
      approvalStore,
      conversationStore,
      memoryStore,
      requestStore,
      logger: options.logger ?? createLogger(() => {}),
      learningReflector: options.learningReflector ?? {
        async learn() {},
      },
      routeClassifier:
        options.routeClassifier ??
        (async () => ({
          route: "react",
          reason: "Deterministic test classification.",
        })),
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    } finally {
      conversationStore.close();
      requestStore.close();
      if (approvalStore instanceof SqliteOpsStore) approvalStore.close();
    }
  }
}

test("POST /chat returns a conversation ID and resumes the saved history", async () => {
  const prompts: string[] = [];
  const strategy = fakeStrategy("react", async (input) => {
    prompts.push(input.input);
    return {
      answer: "A useful answer",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 2, ...emptyContextMetrics() },
    };
  });

  test("POST /chat persists a proposal as HTTP 202 and approval decisions are idempotent", async () => {
    const operations = new SqliteOpsStore(":memory:");
    const requestStore = new SqliteRequestStore(":memory:");
    const strategy = fakeStrategy("react", async (input) => {
      const approvalContext = input.approvalContext;
      assert.ok(approvalContext);
      await approvalContext.recordIntent({
        requestId: approvalContext.requestId,
        conversationId: approvalContext.conversationId,
        operation: "open_incident",
        arguments: {
          title: "Checkout outage",
          service: "Checkout",
          severity: "high",
        },
      });
      return {
        answer: "This completion must not be presented as final.",
        trace: [
          {
            node: "react",
            type: "action",
            tool: "open_incident",
            args: { title: "Checkout outage", service: "Checkout", severity: "high" },
          },
        ],
        metrics: {
          llmCalls: 1,
          latencyMs: 2,
          ...emptyContextMetrics(),
        },
      };
    });

    try {
      await withServer(
        {
          registry: new Map([["react", strategy]]),
          approvalStore: operations,
          requestStore,
        },
        async (baseUrl) => {
          const chatResponse = await fetch(`${baseUrl}/chat`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              userId: "user-1",
              message: "Open an incident for Checkout",
            }),
          });
          const chatBody = (await chatResponse.json()) as {
            requestId: string;
            conversationId: string;
            approval: { approvalId: string; summary: string };
            trace: unknown[];
            metrics: unknown;
          };
          assert.equal(chatResponse.status, 202);
          assert.equal(
            chatBody.requestId,
            chatResponse.headers.get("x-request-id"),
          );
          assert.equal("answer" in chatBody, false);
          assert.equal(chatBody.approval.summary.includes("Checkout"), true);
          assert.equal(operations.listIncidents().length, 0);
          assert.equal(
            requestStore.get(chatBody.requestId)?.status,
            "pending_approval",
          );

          const decisionUrl = `${baseUrl}/approvals/${chatBody.approval.approvalId}`;
          const firstDecision = await fetch(decisionUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ decision: "approve" }),
          });
          const firstBody = await firstDecision.json();
          assert.equal(firstDecision.status, 200);
          assert.equal(operations.listIncidents().length, 1);

          const repeatedDecision = await fetch(decisionUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ decision: "approve" }),
          });
          assert.deepEqual(await repeatedDecision.json(), firstBody);
          assert.equal(operations.listIncidents().length, 1);

          const conflict = await fetch(decisionUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ decision: "deny" }),
          });
          assert.equal(conflict.status, 409);

          const malformed = await fetch(`${baseUrl}/approvals/unknown`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ decision: "approve", operation: "open_incident" }),
          });
          assert.equal(malformed.status, 400);
          assert.doesNotMatch(JSON.stringify(await malformed.json()), /operation/);

          const missing = await fetch(`${baseUrl}/approvals/unknown`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ decision: "approve" }),
          });
          assert.equal(missing.status, 404);
        },
      );
    } finally {
      operations.close();
    }
  });

  test("POST /chat returns sanitized 503 responses with only fallback diagnostics", async () => {
    const fallbackEvent = FallbackTraceEventSchema.parse({
      node: "react",
      type: "fallback",
      primaryModel: "primary-id",
      fallbackModel: "reserve-id",
      failureCategory: "primary_exhausted",
    });

    test("POST /chat excludes detached learning fallback diagnostics from its trace", async () => {
      let resolveDiagnostic!: (event: FallbackTraceEvent) => void;
      const diagnosticReady = new Promise<FallbackTraceEvent>((resolve) => {
        resolveDiagnostic = resolve;
      });
      let primaryCalls = 0;
      const learningReflector = createLearningReflector({
        memoryStore: { async remember() {} },
        assess: async () =>
          createResilientRunnable(
            RunnableLambda.from(async () => {
              primaryCalls += 1;
              throw Object.assign(new Error("provider body must stay private"), {
                status: 503,
              });
            }),
            RunnableLambda.from(async () => ({
              hasLearning: false,
              fact: null,
            })),
            { primaryModel: "learning-primary", fallbackModel: "learning-reserve" },
          ).invoke("latest message"),
        onFallback(event) {
          resolveDiagnostic(event);
        },
      });

      await withServer(
        {
          registry: new Map([["react", fakeStrategy("react")]]),
          learningReflector,
        },
        async (baseUrl) => {
          const response = await fetch(`${baseUrl}/chat`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              userId: "user-1",
              message: "Check service status",
            }),
          });
          const payload = (await response.json()) as {
            trace: Array<{ type: string }>;
          };
          const diagnostic = await diagnosticReady;

          assert.equal(response.status, 200);
          assert.equal(primaryCalls, 3);
          assert.equal(payload.trace.some((event) => event.type === "fallback"), false);
          assert.deepEqual(diagnostic, {
            node: "learning",
            type: "fallback",
            primaryModel: "learning-primary",
            fallbackModel: "learning-reserve",
            failureCategory: "primary_exhausted",
          });
        },
      );
    });

    for (const trace of [[], [fallbackEvent]]) {
      const strategy = fakeStrategy("react", async () => {
        throw new ModelUnavailableError(trace);
      });

      await withServer(
        { registry: new Map([["react", strategy]]) },
        async (baseUrl) => {
          const response = await fetch(`${baseUrl}/chat`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              userId: "user-1",
              message: "Check service status",
            }),
          });
          const payload = (await response.json()) as Record<string, unknown>;

          assert.equal(response.status, 503);
          assert.deepEqual(payload, {
            requestId: response.headers.get("x-request-id"),
            error: "Models unavailable",
            trace,
          });
          assert.equal(payload.requestId, response.headers.get("x-request-id"));
          assert.equal("answer" in payload, false);
          assert.equal("metrics" in payload, false);
          assert.equal("modelUsed" in payload, false);
          assert.doesNotMatch(JSON.stringify(payload), /api-key-secret|raw provider body/);
        },
      );
    }
  });
  const conversationStore = new SqliteConversationStore(":memory:");

  await withServer(
    { registry: new Map([["react", strategy]]), conversationStore },
    async (baseUrl) => {
      const firstResponse = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: "user-1", message: "First question" }),
      });
      assert.equal(firstResponse.status, 200);
      const firstResult = (await firstResponse.json()) as {
        conversationId: string;
        metrics: { historyMessages: number };
      };
      assert.match(firstResult.conversationId, /^conv-/);
      assert.equal(firstResult.metrics.historyMessages, 0);

      const secondResponse = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Follow-up",
          conversationId: firstResult.conversationId,
        }),
      });
      assert.equal(secondResponse.status, 200);
      const secondResult = (await secondResponse.json()) as {
        conversationId: string;
        metrics: { historyMessages: number };
      };
      assert.equal(secondResult.conversationId, firstResult.conversationId);
      assert.equal(secondResult.metrics.historyMessages, 2);
      assert.match(prompts[1] ?? "", /User: First question/);
      assert.match(prompts[1] ?? "", /Assistant: A useful answer/);
      assert.match(prompts[1] ?? "", /Current message: Follow-up/);
    },
  );
});

test("POST /chat returns a successful summary event without exposing transcript or summary text", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const conversationId = conversationStore.create();
  for (let index = 1; index <= 16; index += 1) {
    conversationStore.append(
      conversationId,
      index % 2 === 0 ? "assistant" : "user",
      `private-history-marker-${index}`,
    );
  }
  let summaryCalls = 0;
  let strategyInput = "";
  const strategy = fakeStrategy("react", async ({ input, contextSources }) => {
    strategyInput = input;
    assert.ok(contextSources);
    return {
      answer: "The incident remains open.",
      trace: [{ node: "react", type: "answer", content: "The incident remains open." }],
      metrics: {
        llmCalls: 1,
        latencyMs: 2,
        ...aggregateContextMetrics([
          { inputTokens: 5, sources: contextSources },
        ]),
      },
    };
  });

  await withServer(
    {
      registry: new Map([["react", strategy]]),
      conversationStore,
      summarizer: {
        async summarize() {
          summaryCalls += 1;
          return {
            summary: "- private-summary-marker: incident remains open.",
            inputTokens: 3,
          };
        },
      },
    },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "What is the incident status?",
          conversationId,
        }),
      });

      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        trace: unknown[];
        metrics: { llmCalls: number; promptTokens: number | null };
      };
      assert.deepEqual(payload.trace[0], {
        node: "context",
        type: "summarize",
        messagesSummarized: 8,
        estimatedTokens: estimateTokens(
          "- private-summary-marker: incident remains open.",
        ),
      });
      assert.deepEqual(payload.trace[1], {
        node: "router",
        type: "route",
        route: "react",
        reason: "Deterministic test classification.",
        override: false,
      });
      assert.deepEqual(payload.trace[2], {
        node: "react",
        type: "answer",
        content: "The incident remains open.",
      });
      assert.equal(payload.metrics.llmCalls, 3);
      assert.equal(payload.metrics.promptTokens, 8);
      assert.equal(summaryCalls, 1);
      assert.match(strategyInput, /private-summary-marker/);
      const serialized = JSON.stringify(payload);
      assert.doesNotMatch(serialized, /private-history-marker/);
      assert.doesNotMatch(serialized, /private-summary-marker/);
    },
  );
});

test("POST /chat fails explicitly when summary generation fails", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const conversationId = conversationStore.create();
  for (let index = 1; index <= 16; index += 1) {
    conversationStore.append(
      conversationId,
      index % 2 === 0 ? "assistant" : "user",
      `history-${index}`,
    );
  }
  let strategyCalls = 0;
  const strategy = fakeStrategy("react", async () => {
    strategyCalls += 1;
    return {
      answer: "Unexpected strategy call.",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 1, ...emptyContextMetrics() },
    };
  });

  await withServer(
    {
      registry: new Map([["react", strategy]]),
      conversationStore,
      summarizer: {
        async summarize() {
          throw new Error("sensitive summary generation details");
        },
      },
    },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Retry summary",
          conversationId,
        }),
      });

      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), {
        requestId: response.headers.get("x-request-id"),
        error: "Internal server error",
      });
      assert.equal(strategyCalls, 0);
    },
  );
});

test("POST /chat dynamically routes and returns its result with conversation metadata", async () => {
  const inputs: string[] = [];
  let classifierCalls = 0;
  const react = fakeStrategy("react", async (input) => {
    inputs.push(input.input);
    return {
      answer: "Firing alerts checked.",
      trace: [{ node: "react", type: "answer", content: "Firing alerts checked." }],
      metrics: { llmCalls: 2, latencyMs: 5, ...emptyContextMetrics() },
    };
  });

  test("POST /chat passes only the validated user and current message to learning", async () => {
    let receivedLearningInput: { userId: string; message: string } | undefined;

    await withServer(
      {
        registry: new Map([["react", fakeStrategy("react")]]),
        learningReflector: {
          async learn(userId, message) {
            receivedLearningInput = { userId, message };
          },
        },
      },
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            userId: "user-1",
            message: "Please check this alert.",
          }),
        });

        assert.equal(response.status, 200);
        assert.deepEqual(receivedLearningInput, {
          userId: "user-1",
          message: "Please check this alert.",
        });
        assert.deepEqual(Object.keys(await response.json()).sort(), [
          "answer",
          "conversationId",
          "metrics",
          "requestId",
          "trace",
        ]);
      },
    );
  });

  await withServer({
    registry: new Map([["react", react]]),
    routeClassifier: async () => {
      classifierCalls += 1;
      return {
        route: "react",
        reason: "Deterministic test classification.",
      };
    },
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "user-1", message: "List alerts" }),
    });

    assert.equal(response.status, 200);
    const result = (await response.json()) as {
      answer: string;
      trace: unknown[];
      metrics: { llmCalls: number; latencyMs: number; historyMessages: number };
      conversationId: string;
      requestId: string;
    };
    assert.deepEqual(result, {
      requestId: response.headers.get("x-request-id"),
      answer: "Firing alerts checked.",
      trace: [
        {
          node: "router",
          type: "route",
          route: "react",
          reason: "Deterministic test classification.",
          override: false,
        },
        {
          node: "react",
          type: "answer",
          content: "Firing alerts checked.",
        },
      ],
      metrics: {
        llmCalls: 3,
        latencyMs: 5,
        modelUsed: "test-model",
        historyMessages: 0,
        ...emptyContextMetrics(),
      },
      conversationId: result.conversationId,
    });
    assert.match(result.conversationId, /^conv-/);
    assert.deepEqual(inputs, ["List alerts"]);
  });
  assert.equal(classifierCalls, 1);
});

test("POST /chat returns actual usage separately from estimated source counts", async () => {
  const contextMetrics = aggregateContextMetrics([
    {
      inputTokens: 13,
      sources: {
        currentMessage: "hello",
        conversationHistory: "old",
        recalledMemories: "",
        agentInstructions: "",
        operationalToolContext: "",
      },
    },
  ]);
  const strategy = fakeStrategy("react", async () => ({
    answer: "A measured answer.",
    trace: [],
    metrics: { llmCalls: 1, latencyMs: 1, ...contextMetrics },
  }));

  await withServer({ registry: new Map([["react", strategy]]) }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "user-1", message: "Hello" }),
    });

    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.metrics, {
      llmCalls: 2,
      latencyMs: 1,
      modelUsed: "test-model",
      historyMessages: 0,
      promptTokens: 13,
      contextBreakdown: {
        estimated: true,
        total: 3,
        sources: {
          currentMessage: 2,
          conversationHistory: 1,
          recalledMemories: 0,
          agentInstructions: 0,
          operationalToolContext: 0,
        },
      },
    });
  });
});

test("POST /chat preserves unavailable real usage without substituting estimates", async () => {
  const contextMetrics = aggregateContextMetrics([
    {
      inputTokens: null,
      sources: {
        currentMessage: "hello",
        conversationHistory: "",
        recalledMemories: "",
        agentInstructions: "",
        operationalToolContext: "",
      },
    },
  ]);
  const strategy = fakeStrategy("react", async () => ({
    answer: "An answer with unavailable usage.",
    trace: [],
    metrics: { llmCalls: 1, latencyMs: 1, ...contextMetrics },
  }));

  await withServer({ registry: new Map([["react", strategy]]) }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "user-1", message: "Hello" }),
    });

    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.metrics.promptTokens, null);
    assert.equal(result.metrics.contextBreakdown.estimated, true);
    assert.equal(result.metrics.contextBreakdown.sources.currentMessage, 2);
  });
});

test("POST /chat supports a strategy composed with an injected SQLite store", async (t) => {
  const store = new SqliteOpsStore(":memory:");
  t.after(() => store.close());
  const [listAlerts] = createOpsTools(store);
  const strategy = fakeStrategy("react", async () => {
    const alerts = JSON.parse(
      await listAlerts.invoke({ status: "firing" }),
    ) as unknown[];
    return {
      answer: `${alerts.length} alerts firing.`,
      trace: [],
      metrics: { llmCalls: 0, latencyMs: 1, ...emptyContextMetrics() },
    };
  });

  await withServer(
    { registry: new Map([["react", strategy]]) },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Check firing alerts",
        }),
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).answer, "3 alerts firing.");
    },
  );
});

test("POST /chat selects an explicit strategy and decorates it only when requested", async () => {
  let selectedCalls = 0;
  let decoratedCalls = 0;
  const selected = fakeStrategy("react", async () => {
    selectedCalls += 1;
    return {
      answer: "Selected strategy response",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 1, ...emptyContextMetrics() },
    };
  });
  const registry = new Map([["react", selected]]);

  await withServer(
    {
      registry,
      reflect: (strategy) => ({
        name: `reflected:${strategy.name}`,
        async run(input) {
          decoratedCalls += 1;
          return strategy.run(input);
        },
      }),
    },
    async (baseUrl) => {
      const normalResponse = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Normal",
          strategy: "react",
        }),
      });
      assert.equal(normalResponse.status, 200);
      assert.equal(decoratedCalls, 0);

      const reflectedResponse = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Reflect this",
          strategy: "react",
          reflect: true,
        }),
      });
      assert.equal(reflectedResponse.status, 200);
      assert.equal(decoratedCalls, 1);
      assert.equal(selectedCalls, 2);
    },
  );
});

test("POST /chat records each explicit strategy as an override without classifying", async () => {
  let classifierCalls = 0;
  const registry = new Map(
    ["react", "plan-and-execute", "reflect"].map((name) => [
      name,
      fakeStrategy(name),
    ]),
  );
  await withServer(
    {
      registry,
      routeClassifier: async () => {
        classifierCalls += 1;
        throw new Error("Classifier must not run for explicit strategies.");
      },
    },
    async (baseUrl) => {
      for (const strategy of ["react", "plan-and-execute", "reflect"]) {
        const response = await fetch(`${baseUrl}/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            userId: "user-1",
            message: "Do the requested operation",
            strategy,
          }),
        });

        assert.equal(response.status, 200);
        const payload = (await response.json()) as {
          trace: Array<Record<string, unknown>>;
        };
        assert.deepEqual(payload.trace[0], {
          node: "router",
          type: "route",
          route: strategy,
          reason: "Manual operator override requested via strategy parameter.",
          override: true,
        });
        assert.ok(
          payload.trace.every(
            (event) => typeof event.node === "string" && event.node.length > 0,
          ),
        );
      }
    },
  );
  assert.equal(classifierCalls, 0);
});

test("POST /chat returns 400 issues for invalid and malformed bodies", async () => {
  let calls = 0;
  const react = fakeStrategy("react", async () => {
    calls += 1;
    return {
      answer: "Unexpected call",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 1, ...emptyContextMetrics() },
    };
  });

  await withServer({ registry: new Map([["react", react]]) }, async (baseUrl) => {
    for (const body of [
      JSON.stringify({ message: "  ", reflect: "yes" }),
      JSON.stringify({ message: "Hi", unexpected: true }),
      JSON.stringify({ message: "Missing user ID" }),
      JSON.stringify({ userId: " ", message: "Empty user ID" }),
      "{",
    ]) {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      assert.equal(response.status, 400);
      const payload = (await response.json()) as {
        requestId: string;
        issues: unknown[];
      };
      assert.equal(payload.requestId, response.headers.get("x-request-id"));
      assert.ok(Array.isArray(payload.issues));
      assert.ok(payload.issues.length > 0);
    }
    assert.equal(calls, 0);
  });
});

test("POST /chat returns 422 for unknown strategies without execution", async () => {
  let calls = 0;
  const react = fakeStrategy("react", async () => {
    calls += 1;
    return {
      answer: "Unexpected call",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 1, ...emptyContextMetrics() },
    };
  });

  await withServer({ registry: new Map([["react", react]]) }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "user-1",
        message: "Hi",
        strategy: "missing",
      }),
    });
    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), {
      requestId: response.headers.get("x-request-id"),
      error: "Unknown strategy",
    });
    assert.equal(calls, 0);
  });
});

test("POST /chat rejects malformed and unknown conversation IDs without executing the strategy", async () => {
  let createCalls = 0;
  let strategyCalls = 0;
  const strategy = fakeStrategy("react", async () => {
    strategyCalls += 1;
    return {
      answer: "Unexpected call",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 1, ...emptyContextMetrics() },
    };
  });
  const conversationStore: ConversationStore = {
    create() {
      createCalls += 1;
      return "conv-unexpected";
    },
    append() {
      throw new Error("Unexpected append");
    },
    lastMessages() {
      return [];
    },
    messagesAfter() {
      return [];
    },
    getSummary() {
      return null;
    },
    saveSummary() {},
    close() {},
  };

  await withServer(
    { registry: new Map([["react", strategy]]), conversationStore },
    async (baseUrl) => {
      const malformedResponse = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "Hi", conversationId: " " }),
      });
      assert.equal(malformedResponse.status, 400);

      const unknownResponse = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Hi",
          conversationId: "conv-not-found",
        }),
      });
      assert.equal(unknownResponse.status, 404);
      assert.deepEqual(await unknownResponse.json(), {
        requestId: unknownResponse.headers.get("x-request-id"),
        error: "Unknown conversation",
      });
      assert.equal(createCalls, 0);
      assert.equal(strategyCalls, 0);
    },
  );
});

test("POST /chat returns 504 when strategy execution exceeds the deadline", async () => {
  const slow = fakeStrategy(
    "react",
    () => new Promise((resolve) => setTimeout(() => resolve({
      answer: "Too late",
      trace: [],
      metrics: { llmCalls: 1, latencyMs: 50, ...emptyContextMetrics() },
    }), 50)),
  );

  await withServer(
    { registry: new Map([["react", slow]]), timeoutMs: 5 },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: "user-1", message: "Wait" }),
      });
      assert.equal(response.status, 504);
      assert.deepEqual(await response.json(), {
        requestId: response.headers.get("x-request-id"),
        error: "Request timed out",
      });
    },
  );
});

test("POST /chat returns 500 for strategy failures without leaking the error", async () => {
  const failing = fakeStrategy("react", async () => {
    throw new Error("sensitive internal details");
  });

  await withServer({ registry: new Map([["react", failing]]) }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "user-1", message: "Fail" }),
    });
    assert.equal(response.status, 500);
    const body = (await response.json()) as { requestId: string };
    assert.deepEqual(body, {
      requestId: response.headers.get("x-request-id"),
      error: "Internal server error",
    });
    const storedResponse = await fetch(
      `${baseUrl}/requests/${body.requestId}`,
    );
    const stored = (await storedResponse.json()) as {
      status: string;
      metrics: unknown;
      failureCategory: string;
    };
    assert.equal(storedResponse.status, 200);
    assert.equal(stored.status, "error");
    assert.equal(stored.metrics, null);
    assert.equal(stored.failureCategory, "internal_error");
  });
});

test("POST /chat preserves operational-tool failure handling instead of returning 503", async () => {
  const plan = createPlanAndExecuteStrategy({
    createEngine: () => ({
      async plan() {
        return { steps: ["Check service status"] };
      },
      async execute() {
        throw new Error("Operational tool details.");
      },
      async replan() {
        return {
          decision: "finish",
          answer: "The requested check could not be completed.",
        };
      },
    }),
  });
  const strategy = fakeStrategy("plan-and-execute", async ({ input }) =>
    plan.run({ input, maxIterations: 1 }),
  );

  await withServer(
    {
      registry: new Map([["plan-and-execute", strategy]]),
      routeClassifier: async () => ({
        route: "plan-and-execute",
        reason: "The request requires an operational check.",
      }),
    },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "Check service status",
        }),
      });
      const payload = (await response.json()) as {
        answer: string;
        trace: Array<{ type: string; content?: string }>;
      };

      assert.equal(response.status, 200);
      assert.match(payload.answer, /Some requested actions failed/);
      assert.ok(
        payload.trace.some(
          (event) =>
            event.type === "observation" &&
            event.content?.includes("Operational tool details"),
        ),
      );
      assert.equal(payload.trace.some((event) => event.type === "fallback"), false);
    },
  );
});

test("POST /chat correlates and persists successful request metadata and logs", async () => {
  const lines: string[] = [];
  const strategy = fakeStrategy("react", async () => ({
    answer: "private answer output",
    trace: [
      {
        node: "react",
        type: "action",
        tool: "lookup",
        args: { apiKey: "private trace key" },
      },
      {
        node: "react",
        type: "answer",
        content: "private answer output sk-123456789012345678901234",
      },
    ],
    metrics: {
      llmCalls: 1,
      latencyMs: 2,
      ...emptyContextMetrics(),
      promptTokens: 13,
    },
  }));

  await withServer(
    {
      registry: new Map([["react", strategy]]),
      logger: createLogger((line) => lines.push(line)),
    },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: "user-1",
          message: "private chat message",
        }),
      });
      const body = (await response.json()) as {
        requestId: string;
        trace: TraceEvent[];
      };
      const requestId = response.headers.get("x-request-id");

      assert.equal(response.status, 200);
      assert.ok(requestId);
      assert.equal(body.requestId, requestId);
      assert.ok(body.trace.some((event) => event.type === "route"));
      const action = body.trace.find((event) => event.type === "action");
      assert.equal(action?.args.apiKey, "[REDACTED]");
      const answerTrace = body.trace.find((event) => event.type === "answer");
      assert.ok(answerTrace?.type === "answer");
      assert.equal(
        answerTrace.content,
        "private answer output [REDACTED]",
      );

      const storedResponse = await fetch(`${baseUrl}/requests/${requestId}`);
      const stored = (await storedResponse.json()) as {
        requestId: string;
        userId: string;
        route: string;
        modelUsed: string;
        promptTokens: number | null;
        latencyMs: number;
        status: string;
        metrics: { promptTokens: number | null; historyMessages: number };
        trace: Array<{ node: string; type: string; content?: string }>;
      };
      assert.equal(storedResponse.status, 200);
      assert.equal(stored.requestId, requestId);
      assert.equal(stored.userId, "user-1");
      assert.equal(stored.route, "react");
      assert.equal(stored.modelUsed, "test-model");
      assert.equal(stored.promptTokens, 13);
      assert.equal(stored.latencyMs, 2);
      assert.equal(stored.status, "ok");
      assert.equal(stored.metrics.promptTokens, 13);
      assert.ok(stored.metrics.historyMessages >= 0);
      assert.ok(stored.trace.some((event) => event.type === "route"));

      const parsedLogs = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      assert.ok(parsedLogs.some(
        (log) =>
          log.requestId === requestId &&
          log.node === "resposta" &&
          log.type === "done" &&
          log.route === "react" &&
          log.tokens === 13,
      ));
      assert.ok(parsedLogs.some(
        (log) => log.requestId === requestId && log.node === "react" && log.type === "answer",
      ));
      assert.equal(
        lines.some((line) =>
          line.includes("private chat message") ||
          line.includes("private answer output"),
        ),
        false,
      );
    },
  );
});

test("POST /chat keeps unavailable prompt tokens null in persistence and logs", async () => {
  const lines: string[] = [];
  await withServer(
    {
      registry: new Map([["react", fakeStrategy("react")]]),
      logger: createLogger((line) => lines.push(line)),
    },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: "user-1", message: "Check status" }),
      });
      const { requestId } = (await response.json()) as { requestId: string };
      const storedResponse = await fetch(`${baseUrl}/requests/${requestId}`);
      const stored = (await storedResponse.json()) as {
        promptTokens: number | null;
        metrics: { promptTokens: number | null };
      };
      const logs = lines.map((line) => JSON.parse(line) as Record<string, unknown>);

      assert.equal(response.status, 200);
      assert.equal(storedResponse.status, 200);
      assert.equal(stored.promptTokens, null);
      assert.equal(stored.metrics.promptTokens, null);
      assert.ok(logs.some(
        (log) =>
          log.requestId === requestId &&
          log.node === "resposta" &&
          log.type === "done" &&
          log.tokens === null,
      ));
    },
  );
});

test("POST /chat assigns an ID before parsing malformed JSON", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    const body = (await response.json()) as {
      requestId: string;
      issues: unknown[];
    };
    const requestId = response.headers.get("x-request-id");

    assert.equal(response.status, 400);
    assert.ok(requestId);
    assert.equal(body.requestId, requestId);
    assert.ok(body.issues.length > 0);

    const storedResponse = await fetch(`${baseUrl}/requests/${requestId}`);
    const stored = (await storedResponse.json()) as {
      requestId: string;
      status: string;
      httpStatus: number;
      failureCategory: string;
    };
    assert.equal(storedResponse.status, 200);
    assert.equal(stored.requestId, requestId);
    assert.equal(stored.status, "error");
    assert.equal(stored.httpStatus, 400);
    assert.equal(stored.failureCategory, "malformed_json");
  });
});

test("GET /requests/:id returns a generic 404 and does not expose another request", async () => {
  const requestStore = new SqliteRequestStore(":memory:");
  requestStore.start({
    id: "req-known",
    startedAt: "2026-01-02T03:04:05.000Z",
  });

  await withServer({ requestStore }, async (baseUrl) => {
    const unknownResponse = await fetch(`${baseUrl}/requests/req-unknown`);
    assert.equal(unknownResponse.status, 404);
    assert.deepEqual(await unknownResponse.json(), {
      error: "Request not found",
    });

    const inProgressResponse = await fetch(`${baseUrl}/requests/req-known`);
    const inProgress = (await inProgressResponse.json()) as {
      requestId: string;
      status: string;
      completedAt: string | null;
      httpStatus: number | null;
      metrics: unknown;
      trace: unknown[];
    };
    assert.equal(inProgressResponse.status, 200);
    assert.equal(inProgress.requestId, "req-known");
    assert.equal(inProgress.status, "in_progress");
    assert.equal(inProgress.completedAt, null);
    assert.equal(inProgress.httpStatus, null);
    assert.equal(inProgress.metrics, null);
    assert.deepEqual(inProgress.trace, []);
  });
});

test("GET /stats returns bounded request statistics for the default and explicit windows", async () => {
  const requestStore = new SqliteRequestStore(":memory:");
  const now = Date.now();
  const recentStartedAt = new Date(now - 60 * 60 * 1000).toISOString();
  const oldStartedAt = new Date(now - 48 * 60 * 60 * 1000).toISOString();
  for (const [id, startedAt, promptTokens] of [
    ["req-recent", recentStartedAt, 13],
    ["req-old", oldStartedAt, 21],
  ] as const) {
    requestStore.start({ id, startedAt });
    requestStore.finish(
      {
        id,
        userId: null,
        route: null,
        modelUsed: "vendor/model:free",
        promptTokens,
        latencyMs: 12,
        status: "error",
        completedAt: new Date(Date.parse(startedAt) + 1).toISOString(),
        httpStatus: 500,
        metrics: null,
        failureCategory: "internal_error",
      },
      [],
    );
  }

  await withServer({ requestStore }, async (baseUrl) => {
    const defaultResponse = await fetch(`${baseUrl}/stats`);
    const defaultStats = (await defaultResponse.json()) as {
      since: string;
      totals: { requests: number; errors: number; promptTokens: number; cost: number };
    };
    assert.equal(defaultResponse.status, 200);
    assert.equal(defaultStats.since, "24h");
    assert.deepEqual(defaultStats.totals, {
      requests: 1,
      errors: 1,
      promptTokens: 13,
      promptTokenRequests: 1,
      unreportedPromptTokenRequests: 0,
      cost: 0,
      unpricedRequests: 0,
      p50LatencyMs: 12,
      p95LatencyMs: 12,
    });

    const explicitResponse = await fetch(`${baseUrl}/stats?since=72h`);
    const explicitStats = (await explicitResponse.json()) as {
      since: string;
      totals: { requests: number; promptTokens: number };
    };
    assert.equal(explicitResponse.status, 200);
    assert.equal(explicitStats.since, "72h");
    assert.deepEqual(explicitStats.totals, {
      requests: 2,
      errors: 2,
      promptTokens: 34,
      promptTokenRequests: 2,
      unreportedPromptTokenRequests: 0,
      cost: 0,
      unpricedRequests: 0,
      p50LatencyMs: 12,
      p95LatencyMs: 12,
    });
  });
});

test("GET /stats rejects malformed and unknown query parameters with a sanitized error", async () => {
  await withServer({}, async (baseUrl) => {
    for (const query of ["since=0h", "since=31d", "since=24hours", "unknown=value"]) {
      const response = await fetch(`${baseUrl}/stats?${query}`);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), {
        error: "Invalid statistics query",
      });
    }
  });
});

test("GET /stats returns an empty summary for a window without requests", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/stats?since=1h`);
    const stats = (await response.json()) as {
      totals: { requests: number; cost: number; p50LatencyMs: number | null };
      byRoute: unknown[];
      byModel: unknown[];
    };
    assert.equal(response.status, 200);
    assert.equal(stats.totals.requests, 0);
    assert.equal(stats.totals.cost, 0);
    assert.equal(stats.totals.p50LatencyMs, null);
    assert.deepEqual(stats.byRoute, []);
    assert.deepEqual(stats.byModel, []);
  });
});

test("GET /stats returns all route/model groups without request or trace payloads", async () => {
  const requestStore = new SqliteRequestStore(":memory:");
  const startedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const rows = [
    {
      id: "req-z-route",
      route: "react" as const,
      modelUsed: "vendor/z:free",
      promptTokens: 10,
    },
    {
      id: "req-a-route",
      route: "plan-and-execute" as const,
      modelUsed: "vendor/a-paid",
      promptTokens: null,
    },
    {
      id: "req-null-group",
      route: null,
      modelUsed: null,
      promptTokens: null,
    },
  ];
  for (const row of rows) {
    requestStore.start({ id: row.id, startedAt });
    requestStore.finish(
      {
        id: row.id,
        userId: "private-user",
        route: row.route,
        modelUsed: row.modelUsed,
        promptTokens: row.promptTokens,
        latencyMs: 10,
        status: "error",
        completedAt: new Date(Date.parse(startedAt) + 1).toISOString(),
        httpStatus: 500,
        metrics: null,
        failureCategory: "private-error-detail",
      },
      [],
    );
  }

  await withServer({ requestStore }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/stats`);
    const stats = (await response.json()) as {
      byRoute: Array<{ route: string | null }>;
      byModel: Array<{ modelUsed: string | null }>;
    };

    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(stats).sort(), [
      "byModel",
      "byRoute",
      "from",
      "since",
      "to",
      "totals",
    ]);
    assert.deepEqual(stats.byRoute.map(({ route }) => route), [
      null,
      "plan-and-execute",
      "react",
    ]);
    assert.deepEqual(stats.byModel.map(({ modelUsed }) => modelUsed), [
      null,
      "vendor/a-paid",
      "vendor/z:free",
    ]);
    assert.doesNotMatch(JSON.stringify(stats), /private-user|private-error-detail/);
  });
});
