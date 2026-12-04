import assert from "node:assert/strict";
import test from "node:test";
import {
  beginApprovalDecision,
  beginChatRequest,
  completeApprovalDecision,
  completeChatRequest,
  createInitialChatState,
  failApprovalDecision,
  failChatRequest,
  setChatDraft,
} from "./chat-state.js";

const answer = {
  kind: "answer" as const,
  requestId: "req-1",
  answer: "A useful answer.",
  trace: [],
  metrics: {
    llmCalls: 1,
    latencyMs: 2,
    modelUsed: "test-model",
    promptTokens: null,
    contextBreakdown: {
      estimated: true as const,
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
  },
  conversationId: "conv-1",
};

const pendingApproval = {
  kind: "approval" as const,
  requestId: "req-approval",
  conversationId: "conv-approval",
  approval: {
    approvalId: "approval-1",
    summary: "Open a high-severity incident for Checkout",
  },
  trace: [],
  metrics: answer.metrics,
};

test("chat state appends a user turn and answer and retains conversation ID", () => {
  const draftState = setChatDraft(createInitialChatState(), "Check alerts");
  const loadingState = beginChatRequest(draftState);
  const completedState = completeChatRequest(
    loadingState,
    "Check alerts",
    answer,
  );

  assert.equal(completedState.requestStatus, "idle");
  assert.equal(completedState.conversationId, "conv-1");
  assert.equal(completedState.draft, "");
  assert.deepEqual(
    completedState.turns.map((turn) => turn.role),
    ["user", "assistant"],
  );
});

test("pending approval is a separate turn and decision transitions cannot duplicate", () => {
  const draftState = setChatDraft(createInitialChatState(), "Open an incident");
  const pending = completeChatRequest(
    beginChatRequest(draftState),
    "Open an incident",
    pendingApproval,
  );
  assert.equal(pending.conversationId, "conv-approval");
  assert.equal(pending.turns[1]?.role, "approval");

  const submitting = beginApprovalDecision(pending, "approval-1", "approve");
  assert.equal(
    submitting.turns.find((turn) => turn.role === "approval")?.status,
    "submitting",
  );
  assert.equal(
    beginApprovalDecision(submitting, "approval-1", "approve"),
    submitting,
  );
  const approved = completeApprovalDecision(submitting, "approval-1", {
    approvalId: "approval-1",
    status: "approved",
    result: {
      id: "inc-1",
      title: "Checkout outage",
      service: "Checkout",
      severity: "high",
      status: "open",
      resolvedAt: null,
      summary: null,
    },
  });
  assert.equal(
    approved.turns.find((turn) => turn.role === "approval")?.status,
    "approved",
  );
});

test("approval decision failures preserve a retryable card and sanitized error", () => {
  const pending = completeChatRequest(
    beginChatRequest(createInitialChatState()),
    "Open an incident",
    pendingApproval,
  );
  const failed = failApprovalDecision(
    beginApprovalDecision(pending, "approval-1", "deny"),
    "The decision could not be saved. Try again.",
    "approval-1",
    "deny",
  );

  const card = failed.turns.find((turn) => turn.role === "approval");
  assert.equal(card?.status, "pending");
  assert.equal(card?.errorMessage, "The decision could not be saved. Try again.");
});

test("chat errors preserve the operator draft and expose no raw exception", () => {
  const draftState = setChatDraft(createInitialChatState(), "Check alerts");
  const failedState = failChatRequest(
    beginChatRequest(draftState),
    "Check the API URL and CORS settings, then retry.",
  );

  assert.equal(failedState.requestStatus, "error");
  assert.equal(failedState.draft, "Check alerts");
  assert.equal(failedState.errorMessage, "Check the API URL and CORS settings, then retry.");
});
