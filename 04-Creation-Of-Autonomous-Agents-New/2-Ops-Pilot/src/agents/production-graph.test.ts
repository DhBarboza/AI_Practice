import assert from "node:assert/strict";
import test from "node:test";
import { RunnableLambda } from "@langchain/core/runnables";
import { emptyContextMetrics } from "../context/tokens.js";
import {
  createResilientRunnable,
  getModelUsageCheckpoint,
  getModelUsedSince,
} from "./model.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import type { MemoryStore } from "../memory/memory-store.js";
import type { ReasoningStrategy, TraceEvent } from "./types.js";
import { createProductionGraph } from "./production-graph.js";

function createMemoryStore(): MemoryStore {
  return {
    async remember() {},
    async recall() {
      return [];
    },
    async forget() {
      return false;
    },
  };
}

function strategy(
  name: string,
  calls: string[],
): ReasoningStrategy {
  return {
    name,
    async run() {
      calls.push(name);
      return {
        answer: `${name} completed the request.`,
        trace: [
          {
            node: name,
            type: "answer",
            content: `${name} completed the request.`,
          },
        ],
        metrics: {
          llmCalls: 1,
          latencyMs: 2,
          modelUsed: "test-model",
          ...emptyContextMetrics(),
        },
      };
    },
  };
}

function graphFor(
  conversationStore: SqliteConversationStore,
  strategyCalls: string[],
  routeClassifier: (message: string) => Promise<{
    route: "react" | "plan-and-execute" | "reflect";
    reason: string;
  }>,
) {
  return createProductionGraph({
    conversationStore,
    memoryStore: createMemoryStore(),
    strategyRegistry: new Map([
      ["react", strategy("react", strategyCalls)],
      ["plan-and-execute", strategy("plan-and-execute", strategyCalls)],
      ["reflect", strategy("reflect", strategyCalls)],
    ]),
    routeClassifier,
  });
}

test("production graph routes requests through each strategy and attributes every trace event", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const strategyCalls: string[] = [];
  const graph = graphFor(conversationStore, strategyCalls, async (message) => {
    const normalizedMessage = message.toLowerCase();
    if (normalizedMessage.includes("critical")) {
      return {
        route: "reflect",
        reason: "Critical requests require verification.",
      };
    }
    if (normalizedMessage.includes("investigate")) {
      return {
        route: "plan-and-execute",
        reason: "The request requires multiple steps.",
      };
    }
    return { route: "react", reason: "The request is a direct lookup." };
  });

  test("production graph injects request and conversation identifiers into approval callbacks", async () => {
    const conversationStore = new SqliteConversationStore(":memory:");
    const observed: Array<{ requestId: string; conversationId: string }> = [];
    const approvalStrategy: ReasoningStrategy = {
      name: "react",
      async run(input) {
        assert.ok(input.approvalContext);
        const outcome = await input.approvalContext.recordIntent({
          requestId: input.approvalContext.requestId,
          conversationId: input.approvalContext.conversationId,
          operation: "resolve_incident",
          arguments: { id: "inc-1" },
        });
        assert.equal(outcome.kind, "pending");
        return {
          answer: "Approval required.",
          trace: [{ node: "react", type: "answer", content: "Approval required." }],
          metrics: {
            llmCalls: 1,
            latencyMs: 2,
            modelUsed: "test-model",
            ...emptyContextMetrics(),
          },
        };
      },
    };
    const graph = createProductionGraph({
      conversationStore,
      memoryStore: createMemoryStore(),
      strategyRegistry: new Map([["react", approvalStrategy]]),
    });

    try {
      const response = await graph.invoke({
        userId: "user-1",
        message: "Resolve incident inc-1",
        strategyOverride: "react",
        approvalRequestContext: {
          requestId: "req-approval",
          async recordIntent(input) {
            observed.push({
              requestId: input.requestId,
              conversationId: input.conversationId,
            });
            return {
              kind: "pending",
              approvalId: "approval-1",
              summary: "Resolve incident inc-1",
            };
          },
        },
      });

      assert.equal(response.conversationId, observed[0]?.conversationId);
      assert.deepEqual(observed, [
        {
          requestId: "req-approval",
          conversationId: response.conversationId,
        },
      ]);
      assert.deepEqual(
        conversationStore.lastMessages(response.conversationId, 5).map(
          ({ role, content }) => ({ role, content }),
        ),
        [{ role: "user", content: "Resolve incident inc-1" }],
      );
    } finally {
      conversationStore.close();
    }
  });

  try {
    const cases = [
      {
        message: "List all firing alerts",
        expectedRoute: "react",
      },
      {
        message: "Investigate the alert and check its runbook",
        expectedRoute: "plan-and-execute",
      },
      {
        message: "Resolve the critical incident and verify service health",
        expectedRoute: "reflect",
      },
    ] as const;

    for (const { message, expectedRoute } of cases) {
      const response = await graph.invoke({ userId: "user-1", message });
      const routeEvent = response.trace.find(
        (event) => event.type === "route",
      );
      assert.equal(
        response.trace.filter((event) => event.type === "route").length,
        1,
      );
      assert.deepEqual(routeEvent, {
        node: "router",
        type: "route",
        route: expectedRoute,
        reason:
          expectedRoute === "react"
            ? "The request is a direct lookup."
            : expectedRoute === "reflect"
              ? "Critical requests require verification."
              : "The request requires multiple steps.",
        override: false,
      });
      assert.equal(response.answer, `${expectedRoute} completed the request.`);
      assert.ok(
        response.trace.every(
          (event: TraceEvent) => typeof event.node === "string" && event.node.trim().length > 0,
        ),
      );
    }

    assert.deepEqual(strategyCalls, [
      "react",
      "plan-and-execute",
      "reflect",
    ]);
  } finally {
    conversationStore.close();
  }
});

test("production graph bypasses classification for explicit strategy overrides", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const strategyCalls: string[] = [];
  const graph = createProductionGraph({
    conversationStore,
    memoryStore: createMemoryStore(),
    strategyRegistry: new Map([
      ["react", strategy("react", strategyCalls)],
      ["plan-and-execute", strategy("plan-and-execute", strategyCalls)],
      ["reflect", strategy("reflect", strategyCalls)],
    ]),
    routeClassifier: async () => {
      throw new Error("Classifier must not run for an override.");
    },
  });

  try {
    const response = await graph.invoke({
      userId: "user-1",
      message: "List alerts",
      strategyOverride: "plan-and-execute",
    });

    assert.deepEqual(response.trace[0], {
      node: "router",
      type: "route",
      route: "plan-and-execute",
      reason: "Manual operator override requested via strategy parameter.",
      override: true,
    });
    assert.deepEqual(strategyCalls, ["plan-and-execute"]);
    assert.equal(response.metrics.llmCalls, 1);
  } finally {
    conversationStore.close();
  }
});

test("production graph falls back to react when route classification fails", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const strategyCalls: string[] = [];
  const graph = graphFor(conversationStore, strategyCalls, async () => {
    throw new Error("Classifier failure details are not exposed.");
  });

  try {
    const response = await graph.invoke({
      userId: "user-1",
      message: "Check service status",
    });
    assert.equal(response.trace[0]?.type, "route");
    assert.equal(response.trace[0]?.node, "router");
    assert.equal(response.trace[0]?.route, "react");
    assert.match(response.trace[0]?.reason ?? "", /defaulted to the react strategy/);
    assert.deepEqual(strategyCalls, ["react"]);
  } finally {
    conversationStore.close();
  }
});

test("production graph attributes reserve activation and reports its answer model", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  let primaryCalls = 0;
  let reserveCalls = 0;
  const fallbackStrategy: ReasoningStrategy = {
    name: "react",
    async run() {
      const checkpoint = getModelUsageCheckpoint();
      const answer = await createResilientRunnable(
        RunnableLambda.from(async () => {
          primaryCalls += 1;
          throw Object.assign(new Error("provider detail must stay private"), {
            status: 503,
          });
        }),
        RunnableLambda.from(async () => {
          reserveCalls += 1;
          return "reserve answer";
        }),
        { primaryModel: "primary-id", fallbackModel: "reserve-id" },
      ).invoke("request");

      return {
        answer,
        trace: [{ node: "react", type: "answer", content: answer }],
        metrics: {
          llmCalls: 1,
          latencyMs: 2,
          modelUsed: getModelUsedSince(checkpoint),
          ...emptyContextMetrics(),
        },
      };
    },
  };
  const graph = createProductionGraph({
    conversationStore,
    memoryStore: createMemoryStore(),
    strategyRegistry: new Map([["react", fallbackStrategy]]),
  });

  try {
    const response = await graph.invoke({
      userId: "user-1",
      message: "Check service status",
      strategyOverride: "react",
    });

    assert.equal(primaryCalls, 3);
    assert.equal(reserveCalls, 1);
    assert.equal(response.answer, "reserve answer");
    assert.equal(response.metrics.modelUsed, "reserve-id");
    assert.deepEqual(
      response.trace.filter((event) => event.type === "fallback"),
      [
        {
          node: "react",
          type: "fallback",
          primaryModel: "primary-id",
          fallbackModel: "reserve-id",
          failureCategory: "primary_exhausted",
        },
      ],
    );
  } finally {
    conversationStore.close();
  }
});

test("production graph isolates concurrent telemetry and keeps the final answer model", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  let reserveCalls = 0;
  const multiCallStrategy: ReasoningStrategy = {
    name: "react",
    async run(input) {
      const checkpoint = getModelUsageCheckpoint();
      const firstCall = await createResilientRunnable(
        RunnableLambda.from(async (prompt: string) => {
          if (prompt.includes("fallback request")) {
            throw Object.assign(new Error("provider details"), { status: 503 });
          }
          return "primary intermediate";
        }),
        RunnableLambda.from(async () => {
          reserveCalls += 1;
          return "reserve intermediate";
        }),
        { primaryModel: "first-primary", fallbackModel: "first-reserve" },
      ).invoke(input.input);
      const answer = await createResilientRunnable(
        RunnableLambda.from(async () => "final answer"),
        undefined,
        { primaryModel: "final-primary" },
      ).invoke(firstCall);

      return {
        answer,
        trace: [{ node: "react", type: "answer", content: answer }],
        metrics: {
          llmCalls: 2,
          latencyMs: 2,
          modelUsed: getModelUsedSince(checkpoint),
          ...emptyContextMetrics(),
        },
      };
    },
  };
  const graph = createProductionGraph({
    conversationStore,
    memoryStore: createMemoryStore(),
    strategyRegistry: new Map([["react", multiCallStrategy]]),
  });

  try {
    const [fallbackResponse, primaryResponse] = await Promise.all([
      graph.invoke({
        userId: "user-1",
        message: "fallback request",
        strategyOverride: "react",
      }),
      graph.invoke({
        userId: "user-2",
        message: "primary request",
        strategyOverride: "react",
      }),
    ]);

    assert.equal(reserveCalls, 1);
    assert.equal(fallbackResponse.metrics.modelUsed, "final-primary");
    assert.equal(primaryResponse.metrics.modelUsed, "final-primary");
    assert.deepEqual(
      fallbackResponse.trace.filter((event) => event.type === "fallback"),
      [
        {
          node: "react",
          type: "fallback",
          primaryModel: "first-primary",
          fallbackModel: "first-reserve",
          failureCategory: "primary_exhausted",
        },
      ],
    );
    assert.equal(
      primaryResponse.trace.some((event) => event.type === "fallback"),
      false,
    );
  } finally {
    conversationStore.close();
  }
});

test("production graph includes context and router fallbacks without changing answer provenance", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const conversationId = conversationStore.create();
  for (let index = 0; index < 32; index += 1) {
    conversationStore.append(
      conversationId,
      index % 2 === 0 ? "user" : "assistant",
      `history-${index}`,
    );
  }
  const graph = createProductionGraph({
    conversationStore,
    memoryStore: createMemoryStore(),
    strategyRegistry: new Map([["react", strategy("react", [])]]),
    summarizer: {
      async summarize() {
        return createResilientRunnable(
          RunnableLambda.from(async () => {
            throw Object.assign(new Error("summary provider detail"), {
              status: 503,
            });
          }),
          RunnableLambda.from(async () => ({
            summary: "A concise summary.",
            inputTokens: 4,
          })),
          { primaryModel: "summary-primary", fallbackModel: "summary-reserve" },
        ).invoke("summarize");
      },
    },
    routeClassifier: async (message) =>
      createResilientRunnable(
        RunnableLambda.from(async () => {
          throw Object.assign(new Error("router provider detail"), {
            status: 503,
          });
        }),
        RunnableLambda.from(async () => ({
          route: "react" as const,
          reason: "Reserve routing decision.",
        })),
        { primaryModel: "router-primary", fallbackModel: "router-reserve" },
      ).invoke(message),
  });

  try {
    const response = await graph.invoke({
      userId: "user-1",
      message: "Check current status",
      conversationId,
    });

    assert.deepEqual(
      response.trace
        .filter((event) => event.type === "fallback")
        .map((event) => (event.type === "fallback" ? event.node : "")),
      ["context", "router"],
    );
    assert.equal(response.metrics.modelUsed, "test-model");
  } finally {
    conversationStore.close();
  }
});

test("production graph supports team routing and preserves team handoff attribution", async () => {
  const conversationStore = new SqliteConversationStore(":memory:");
  const strategyCalls: string[] = [];
  let classifierCalls = 0;
  const team: ReasoningStrategy = {
    name: "team",
    async run() {
      strategyCalls.push("team");
      return {
        answer: "Team response.",
        trace: [
          {
            node: "team-supervisor",
            type: "handoff",
            source: "supervisor",
            destination: "analyst",
            brief: "Collect factual evidence.",
          },
        ],
        metrics: {
          llmCalls: 1,
          latencyMs: 1,
          modelUsed: "test-model",
          ...emptyContextMetrics(),
        },
      };
    },
  };
  const graph = createProductionGraph({
    conversationStore,
    memoryStore: createMemoryStore(),
    strategyRegistry: new Map([
      ["team", team],
      ["react", strategy("react", strategyCalls)],
    ]),
    routeClassifier: async () => {
      classifierCalls += 1;
      return { route: "team", reason: "Coordinate the investigation." };
    },
  });

  try {
    const automatic = await graph.invoke({
      userId: "user-1",
      message: "Investigate the active incident.",
    });
    const explicit = await graph.invoke({
      userId: "user-1",
      message: "Investigate the active incident.",
      strategyOverride: "team",
    });
    const nonTeam = await graph.invoke({
      userId: "user-1",
      message: "List alerts.",
      strategyOverride: "react",
    });

    assert.deepEqual(
      automatic.trace.find((event) => event.type === "route"),
      {
        node: "router",
        type: "route",
        route: "team",
        reason: "Coordinate the investigation.",
        override: false,
      },
    );
    assert.deepEqual(
      automatic.trace.find((event) => event.type === "handoff"),
      {
        node: "team-supervisor",
        type: "handoff",
        source: "supervisor",
        destination: "analyst",
        brief: "Collect factual evidence.",
      },
    );
    const explicitRoute = explicit.trace.find((event) => event.type === "route");
    assert.equal(
      explicitRoute?.type === "route" ? explicitRoute.override : false,
      true,
    );
    assert.equal(nonTeam.answer, "react completed the request.");
    assert.equal(classifierCalls, 1);
    assert.deepEqual(strategyCalls, ["team", "team", "react"]);
  } finally {
    conversationStore.close();
  }
});
