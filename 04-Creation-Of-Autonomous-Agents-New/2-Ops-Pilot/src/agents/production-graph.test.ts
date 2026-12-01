import assert from "node:assert/strict";
import test from "node:test";
import { emptyContextMetrics } from "../context/tokens.js";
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
