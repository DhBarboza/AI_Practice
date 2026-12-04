import assert from "node:assert/strict";
import test from "node:test";
import { emptyContextMetrics } from "../context/tokens.js";
import { MemoryOpsStore } from "./store.js";
import { createPlanAndExecuteStrategy } from "./plan-and-execute.js";
import type { PlanEngine } from "./plan-and-execute.js";
import type { ApprovalContext } from "./types.js";

test("plan-and-execute passes request-scoped approval context to its tool engine", async () => {
  let receivedContext: ApprovalContext | undefined;
  const engine: PlanEngine = {
    async plan() {
      return { steps: [], answer: "No action needed." };
    },
    async replan() {
      return { decision: "finish", answer: "Done." };
    },
    async execute() {
      throw new Error("No execution should be needed.");
    },
  };
  const strategy = createPlanAndExecuteStrategy({
    createStore: () => new MemoryOpsStore(),
    createEngine(_store, _memory, _recordUsage, _sources, approvalContext) {
      receivedContext = approvalContext;
      return engine;
    },
  });
  const approvalContext: ApprovalContext = {
    requestId: "req-plan",
    conversationId: "conv-plan",
    async recordIntent() {
      return {
        kind: "pending",
        approvalId: "approval-plan",
        summary: "Open an incident.",
      };
    },
  };

  const result = await strategy.run({
    input: "Check service status",
    maxIterations: 2,
    approvalContext,
  });

  assert.equal(receivedContext, approvalContext);
  assert.equal(result.answer, "No action needed.");
  assert.equal(result.metrics.llmCalls, 1);
  assert.equal(result.metrics.contextBreakdown.estimated, true);
});
