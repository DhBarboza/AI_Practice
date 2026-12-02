import assert from "node:assert/strict";
import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { RunnableLambda } from "@langchain/core/runnables";
import test from "node:test";
import { emptyContextMetrics } from "../context/tokens.js";
import {
  createResilientRunnable,
  ModelUnavailableError,
  runWithModelTelemetry,
} from "./model.js";
import {
  createPlanAndExecuteStrategy,
  type PlanEngine,
} from "./plan-and-execute.js";
import { createReactStrategy } from "./react.js";
import { withReflection } from "./reflection.js";
import { ReasoningResultSchema } from "./types.js";
import { MemoryOpsStore } from "./store.js";

test("ReAct strategy produces a typed trace and counts returned model messages", async () => {
  const strategy = createReactStrategy({
    runAgent: async () => [
      new AIMessage({
        content: "",
        tool_calls: [
          {
            name: "list_alerts",
            args: { status: "firing" },
            id: "call-1",
            type: "tool_call",
          },
        ],
      }),
      new ToolMessage({
        content: '[{"id":"alert-001"}]',
        tool_call_id: "call-1",
        name: "list_alerts",
      }),
      new AIMessage("One alert is firing."),
    ],
  });

  const result = await strategy.run({ input: "List firing alerts", maxIterations: 1 });
  assert.equal(result.answer, "One alert is firing.");
  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.trace[1]?.type, "action");
  assert.deepEqual(
    result.trace[1]?.type === "action" ? result.trace[1].args : undefined,
    { status: "firing" },
  );
  assert.deepEqual(ReasoningResultSchema.parse(result), result);
});

test("ReAct strategy sums real input-token usage across AI messages", async () => {
  const strategy = createReactStrategy({
    runAgent: async () => [
      new AIMessage({
        content: "Checking the alerts.",
        usage_metadata: {
          input_tokens: 7,
          output_tokens: 3,
          total_tokens: 10,
        },
      }),
      new AIMessage({
        content: "There are no firing alerts.",
        usage_metadata: {
          input_tokens: 13,
          output_tokens: 6,
          total_tokens: 19,
        },
      }),
    ],
  });

  const result = await strategy.run({
    input: "List alerts",
    maxIterations: 1,
  });

  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.metrics.promptTokens, 20);
});

test("ReAct strategy reports usage unavailable if one AI message lacks metadata", async () => {
  const strategy = createReactStrategy({
    runAgent: async () => [
      new AIMessage({
        content: "Checking.",
        usage_metadata: {
          input_tokens: 7,
          output_tokens: 2,
          total_tokens: 9,
        },
      }),
      new AIMessage("No firing alerts."),
    ],
  });

  const result = await strategy.run({
    input: "List alerts",
    maxIterations: 1,
  });

  assert.equal(result.metrics.promptTokens, null);
});

test("Plan-and-Execute records actual usage from each engine model call", async () => {
  const strategy = createPlanAndExecuteStrategy({
    enableReplanning: false,
    createEngine: (_store, _memoryContext, recordUsage) => ({
      async plan() {
        recordUsage?.({
          inputTokens: 17,
          sources: {
            currentMessage: "List alerts",
            conversationHistory: "",
            recalledMemories: "",
            agentInstructions: "Create a plan.",
            operationalToolContext: "",
          },
        });
        return { steps: ["list alerts"] };
      },
      async replan() {
        throw new Error("The empty plan must not be replanned.");
      },
      async execute() {
        recordUsage?.({
          inputTokens: 23,
          sources: {
            currentMessage: "List alerts",
            conversationHistory: "",
            recalledMemories: "",
            agentInstructions: "Execute this plan.",
            operationalToolContext: "",
          },
        });
        return {
          tool: "list_alerts",
          args: {},
          output: [],
        };
      },
    }),
  });

  const result = await strategy.run({
    input: "List alerts",
    maxIterations: 1,
  });

  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.metrics.promptTokens, 40);
  assert.equal(result.metrics.contextBreakdown.sources.agentInstructions, 9);
});

test("Plan-and-Execute reports usage unavailable when an engine call omits it", async () => {
  const strategy = createPlanAndExecuteStrategy({
    enableReplanning: false,
    createEngine: (_store, _memoryContext, recordUsage) => ({
      async plan() {
        recordUsage?.({
          inputTokens: 17,
          sources: {
            currentMessage: "List alerts",
            conversationHistory: "",
            recalledMemories: "",
            agentInstructions: "Create a plan.",
            operationalToolContext: "",
          },
        });
        return { steps: ["list alerts"] };
      },
      async replan() {
        throw new Error("Replanning is disabled.");
      },
      async execute() {
        return {
          tool: "list_alerts",
          args: {},
          output: [],
        };
      },
    }),
  });

  const result = await strategy.run({
    input: "List alerts",
    maxIterations: 1,
  });

  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.metrics.promptTokens, null);
});

test("ReAct strategy rejects invalid inputs before invoking its agent", async () => {
  let invoked = false;
  const strategy = createReactStrategy({
    runAgent: async () => {
      invoked = true;
      return [];
    },
  });

  await assert.rejects(
    strategy.run({ input: " ", maxIterations: 1 }),
  );
  assert.equal(invoked, false);
});

test("ReAct strategy refuses tool actions beyond maxIterations", async () => {
  const allowed: boolean[] = [];
  const strategy = createReactStrategy({
    runAgent: async (_input, _maxIterations, _store, allowToolCall) => {
      allowed.push(allowToolCall());
      allowed.push(allowToolCall());
      return [new AIMessage("Stopped at the action limit.")];
    },
  });

  test("ReAct and Plan-and-Execute use the injected operations store", async () => {
    const store = new MemoryOpsStore();
    let reactStore: unknown;
    const react = createReactStrategy({
      createStore: () => store,
      runAgent: async (_input, _maxIterations, injectedStore) => {
        reactStore = injectedStore;
        return [new AIMessage("Store injected.")];
      },
    });
    await react.run({ input: "Check operations", maxIterations: 1 });
    assert.equal(reactStore, store);

    let planStore: unknown;
    const plan = createPlanAndExecuteStrategy({
      createStore: () => store,
      createEngine: (injectedStore) => {
        planStore = injectedStore;
        return {
          async plan() {
            return { steps: [], answer: "No action required." };
          },
          async replan() {
            return { decision: "finish", answer: "No action required." };
          },
          async execute() {
            throw new Error("No execution expected.");
          },
        };
      },
    });
    await plan.run({ input: "Check operations", maxIterations: 1 });
    assert.equal(planStore, store);
  });

  await strategy.run({ input: "List alerts", maxIterations: 1 });
  assert.deepEqual(allowed, [true, false]);
});

test("Plan-and-Execute replans after each tool action and respects the action budget", async () => {
  const calls = { planned: 0, replanned: 0, executed: 0 };
  let replanPrompt = "";
  const engine: PlanEngine = {
    async plan() {
      calls.planned += 1;
      return {
        steps: ["List the firing alerts", "Open an incident for Checkout"],
      };
    },
    async execute() {
      calls.executed += 1;
      return {
        tool: "list_alerts",
        args: { status: "firing" },
        output: '[{"id":"alert-001"}]',
      };
    },
    async replan(prompt) {
      calls.replanned += 1;
      replanPrompt = prompt;
      return {
        decision: "finish",
        answer: "There are firing alerts.",
      };
    },
  };
  const strategy = createPlanAndExecuteStrategy({
    createEngine: () => engine,
  });

  const result = await strategy.run({ input: "Check and open incident", maxIterations: 1 });
  assert.equal(calls.planned, 1);
  assert.equal(calls.replanned, 1);
  assert.equal(calls.executed, 1);
  assert.equal(result.metrics.llmCalls, 3);
  assert.equal(result.trace.filter((event) => event.type === "action").length, 1);
  assert.match(replanPrompt, /List the firing alerts/);
  assert.match(replanPrompt, /alert-001/);
  assert.equal(result.answer, "There are firing alerts.");
});

test("Plan-and-Execute can execute the initial plan without invoking the replanner", async () => {
  const executed: string[] = [];
  let replanned = false;
  const strategy = createPlanAndExecuteStrategy({
    enableReplanning: false,
    createEngine: () => ({
      async plan() {
        return { steps: ["First action", "Second action"] };
      },
      async execute(step) {
        executed.push(step);
        return {
          tool: "list_alerts",
          args: { status: "firing" },
          output: "[]",
        };
      },
      async replan() {
        replanned = true;
        throw new Error("Replanner must not be called.");
      },
    }),
  });

  const result = await strategy.run({ input: "Run the plan", maxIterations: 4 });

  assert.deepEqual(executed, ["First action", "Second action"]);
  assert.equal(replanned, false);
  assert.equal(result.answer, "Completed 2 planned action(s).");
  assert.equal(result.metrics.llmCalls, 3);
  assert.equal(result.trace.at(-1)?.type, "answer");
});

test("Plan-and-Execute never executes more than eight steps", async () => {
  let executed = 0;
  let replanned = 0;
  const engine: PlanEngine = {
    async plan() {
      return {
        steps: Array.from({ length: 10 }, (_, index) => `Step ${index + 1}`),
      };
    },
    async execute() {
      executed += 1;
      return {
        tool: "list_alerts",
        args: { status: "all" },
        output: "[]",
      };
    },
    async replan() {
      replanned += 1;
      return {
        decision: replanned < 8 ? "continue" : "finish",
        answer: "Stopped at the action limit.",
      };
    },
  };
  const result = await createPlanAndExecuteStrategy({
    createEngine: () => engine,
  }).run({ input: "List alerts repeatedly", maxIterations: 20 });

  assert.equal(executed, 8);
  assert.equal(result.trace.filter((event) => event.type === "action").length, 8);
  assert.equal(result.metrics.llmCalls, 17);
  assert.equal(result.answer, "Stopped at the action limit.");
});

test("Plan-and-Execute returns directly when the planner has no steps", async () => {
  let replanned = false;
  let executed = false;
  const engine: PlanEngine = {
    async plan() {
      return { steps: [], answer: "No action is needed." };
    },
    async execute() {
      executed = true;
      return {
        tool: "list_alerts",
        args: {},
        output: "",
      };
    },
    async replan() {
      replanned = true;
      return { decision: "finish", answer: "" };
    },
  };
  const strategy = createPlanAndExecuteStrategy({
    createEngine: () => engine,
  });

  const result = await strategy.run({ input: "Say hello", maxIterations: 2 });
  assert.equal(result.answer, "No action is needed.");
  assert.equal(result.metrics.llmCalls, 1);
  assert.equal(replanned, false);
  assert.equal(executed, false);
});

test("Plan-and-Execute replaces the remaining plan when replanning requests an adjustment", async () => {
  const executedSteps: string[] = [];
  let replanned = false;
  const engine: PlanEngine = {
    async plan() {
      return { steps: ["Initial step", "Step that should be replaced"] };
    },
    async execute(step) {
      executedSteps.push(step);
      return {
        tool: "list_alerts",
        args: { status: "all" },
        output: "Observed alerts.",
      };
    },
    async replan() {
      if (!replanned) {
        replanned = true;
        return {
          decision: "adjust",
          steps: ["Replacement step"],
          critique: "The original follow-up is not needed.",
        };
      }
      return { decision: "finish", answer: "Done." };
    },
  };
  const result = await createPlanAndExecuteStrategy({
    createEngine: () => engine,
  }).run({ input: "Review alerts", maxIterations: 4 });

  assert.deepEqual(executedSteps, ["Initial step", "Replacement step"]);
  assert.equal(result.answer, "Done.");
  assert.equal(result.metrics.llmCalls, 5);
});

test("Plan-and-Execute includes tool failures in observations and final answer", async () => {
  const engine: PlanEngine = {
    async plan() {
      return { steps: ["Resolve the missing incident"] };
    },
    async execute() {
      throw new Error("Unknown incident: missing");
    },
    async replan() {
      return { decision: "finish", answer: "I could not resolve the incident." };
    },
  };
  const result = await createPlanAndExecuteStrategy({
    createEngine: () => engine,
  }).run({ input: "Resolve missing incident", maxIterations: 1 });

  assert.match(result.answer, /Some requested actions failed/);
  assert.ok(
    result.trace.some(
      (event) =>
        event.type === "observation" &&
        event.content.includes("Unknown incident: missing"),
    ),
  );
});

test("chat user context reaches both strategy tool factories without changing model input", async () => {
  const memoryStore = {
    async remember() {},
    async recall() {
      return [];
    },
    async forget() {
      return false;
    },
  };
  let reactContext: unknown;
  const react = createReactStrategy({
    memoryStore,
    runAgent: async (input, _maxIterations, _store, _allowToolCall, context) => {
      reactContext = context;
      assert.equal(input, "Please forget my old preference.");
      assert.doesNotMatch(input, /user-a/);
      return [new AIMessage("ReAct complete.")];
    },
  });

  await react.run({
    input: "Please forget my old preference.",
    maxIterations: 1,
    userId: "user-a",
  });

  assert.deepEqual(reactContext, { memoryStore, userId: "user-a" });

  let planContext: unknown;
  const plan = createPlanAndExecuteStrategy({
    memoryStore,
    createEngine: (_store, context) => {
      planContext = context;
      return {
        async plan(prompt) {
          assert.equal(prompt, "Please forget my old preference.");
          assert.doesNotMatch(prompt, /user-a/);
          return { steps: [], answer: "Plan complete." };
        },
        async replan() {
          return { decision: "finish", answer: "Plan complete." };
        },
        async execute() {
          throw new Error("No execution expected.");
        },
      };
    },
  });

  await plan.run({
    input: "Please forget my old preference.",
    maxIterations: 1,
    userId: "user-a",
  });

  assert.deepEqual(planContext, { memoryStore, userId: "user-a" });
});

test("reflection reports the answer model rather than a later critic model", async () => {
  const strategy = {
    name: "test",
    async run() {
      return ReasoningResultSchema.parse({
        answer: "final answer",
        trace: [],
        metrics: {
          llmCalls: 1,
          latencyMs: 1,
          modelUsed: "answer-model",
          ...emptyContextMetrics(),
        },
      });
    },
  };
  const reflectingStrategy = withReflection(strategy, {
    critic: async () => {
      await createResilientRunnable(
        RunnableLambda.from(async () => "approved"),
        undefined,
        { primaryModel: "critic-model" },
      ).invoke("review");
      return { approved: true, feedback: "" };
    },
  });

  const { result, telemetry } = await runWithModelTelemetry(() =>
    reflectingStrategy.run({
      input: "review this answer",
      maxIterations: 2,
    }),
  );

  assert.equal(result.answer, "final answer");
  assert.equal(result.metrics.modelUsed, "answer-model");
  assert.equal(telemetry.modelUsed, "critic-model");
});

test("Plan-and-Execute does not convert model unavailability into a tool failure", async () => {
  const strategy = createPlanAndExecuteStrategy({
    createEngine: () => ({
      async plan() {
        return { steps: ["Check alerts"] };
      },
      async execute() {
        throw new ModelUnavailableError([]);
      },
      async replan() {
        throw new Error("Unreachable after model outage.");
      },
    }),
  });

  await assert.rejects(
    strategy.run({ input: "Check alerts", maxIterations: 1 }),
    ModelUnavailableError,
  );
});
