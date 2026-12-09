import assert from "node:assert/strict";
import test from "node:test";
import {
  ApprovalChatResponseSchema,
  ChatRequestSchema,
  ChatSuccessResponseSchema,
  TraceEventSchema,
} from "./schemas.js";

const metrics = {
  llmCalls: 1,
  latencyMs: 2,
  modelUsed: "test-model",
  promptTokens: null,
  contextBreakdown: {
    estimated: true,
    total: 0,
    sources: {
      currentMessage: 0,
      conversationHistory: 0,
      recalledMemories: 0,
      agentInstructions: 0,
      operationalToolContext: 0,
    },
  },
  historyMessages: 0,
};

test("validates a successful chat response and preserves typed trace order", () => {
  const trace = [
    { node: "router", type: "route", route: "react", reason: "direct" },
    { node: "react", type: "thought", content: "Inspect alerts." },
    { node: "react", type: "action", tool: "list_alerts", args: {} },
    {
      node: "react",
      type: "observation",
      tool: "list_alerts",
      content: "[]",
    },
    { node: "react", type: "answer", content: "No active alerts." },
  ];

  const parsed = ChatSuccessResponseSchema.parse({
    requestId: "req-1",
    answer: "No active alerts.",
    trace,
    metrics,
    conversationId: "conv-1",
  });

  assert.deepEqual(parsed.trace, trace);
});

test("validates a pending approval response without accepting a completed answer", () => {
  const parsed = ApprovalChatResponseSchema.parse({
    requestId: "req-2",
    conversationId: "conv-2",
    approval: {
      approvalId: "approval-1",
      summary: "Open an incident for Payments.",
    },
    trace: [],
    metrics,
  });

  assert.equal(parsed.approval.approvalId, "approval-1");
  assert.equal(
    ApprovalChatResponseSchema.safeParse({
      ...parsed,
      answer: "This must not be a completed answer.",
    }).success,
    false,
  );
});

test("accepts unknown trace types but rejects malformed known types", () => {
  assert.equal(
    TraceEventSchema.safeParse({
      node: "future-node",
      type: "future-event",
      detail: "safe fallback text",
    }).success,
    true,
  );
  assert.equal(
    TraceEventSchema.safeParse({
      node: "react",
      type: "action",
      tool: "list_alerts",
      args: [],
    }).success,
    false,
  );
});

test("validates the team request route and strict handoff events", () => {
  assert.equal(
    ChatRequestSchema.safeParse({
      userId: "operator-1",
      message: "Investigate the incident.",
      strategy: "team",
    }).success,
    true,
  );

  const handoff = {
    node: "team-supervisor",
    type: "handoff",
    source: "supervisor",
    destination: "analyst",
    brief: "Collect factual evidence.",
  };
  assert.deepEqual(TraceEventSchema.parse(handoff), handoff);
  for (const invalid of [
    { ...handoff, destination: "supervisor" },
    { ...handoff, brief: "" },
    { ...handoff, blackboard: { requestContext: "private" } },
  ]) {
    assert.equal(TraceEventSchema.safeParse(invalid).success, false);
  }
});
