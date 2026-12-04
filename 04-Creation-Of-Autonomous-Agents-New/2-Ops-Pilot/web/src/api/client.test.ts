import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient, ApiClientError } from "./client.js";

const response = {
  requestId: "req-1",
  answer: "A useful answer.",
  trace: [],
  metrics: {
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
  },
  conversationId: "conv-1",
};

const approvalResponse = {
  requestId: "req-approval",
  conversationId: "conv-approval",
  approval: {
    approvalId: "approval-1",
    summary: "Open a high-severity incident for Checkout",
  },
  trace: [],
  metrics: response.metrics,
};

test("sendChat validates success and reuses the returned conversation ID", async () => {
  const sent: Array<{ url: string; body: unknown }> = [];
  let callCount = 0;
  const client = createApiClient({
    apiBaseUrl: "https://api.example/ops/",
    fetchImpl: async (input, init) => {
      sent.push({
        url: String(input),
        body: JSON.parse(String(init?.body)) as unknown,
      });
      callCount += 1;
      return new Response(
        JSON.stringify({
          ...response,
          requestId: `req-${callCount}`,
          conversationId: "conv-1",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  const first = await client.sendChat({
    userId: "browser-user",
    message: "Check alerts",
  });
  const second = await client.sendChat({
    userId: "browser-user",
    message: "Any incidents?",
    conversationId: first.conversationId,
  });

  if (first.kind !== "answer") assert.fail("Expected a completed answer.");
  assert.equal(first.answer, "A useful answer.");
  if (second.kind !== "answer") assert.fail("Expected a completed answer.");
  assert.equal(second.conversationId, "conv-1");
  assert.deepEqual(sent, [
    {
      url: "https://api.example/ops/chat",
      body: { userId: "browser-user", message: "Check alerts" },
    },
    {
      url: "https://api.example/ops/chat",
      body: {
        userId: "browser-user",
        message: "Any incidents?",
        conversationId: "conv-1",
      },
    },
  ]);
});

test("sendChat validates HTTP 202 as a pending approval without treating it as an answer", async () => {
  const client = createApiClient({
    apiBaseUrl: "https://api.example/ops",
    fetchImpl: async (input) => {
      assert.equal(String(input), "https://api.example/ops/chat");
      return new Response(JSON.stringify(approvalResponse), { status: 202 });
    },
  });

  const outcome = await client.sendChat({
    userId: "browser-user",
    message: "Open an incident",
  });

  assert.equal(outcome.kind, "approval");
  assert.equal(outcome.approval.approvalId, "approval-1");
  assert.equal("answer" in outcome, false);
});

test("decideApproval sends only a strict decision and validates its response", async () => {
  let sent: { url: string; method: string | undefined; body: unknown } | null =
    null;
  const client = createApiClient({
    apiBaseUrl: "https://api.example/ops/",
    fetchImpl: async (input, init) => {
      sent = {
        url: String(input),
        method: init?.method,
        body: JSON.parse(String(init?.body)) as unknown,
      };
      return new Response(
        JSON.stringify({
          approvalId: "approval/1",
          status: "denied",
        }),
        { status: 200 },
      );
    },
  });

  const decision = await client.decideApproval("approval/1", {
    decision: "deny",
  });

  assert.deepEqual(decision, { approvalId: "approval/1", status: "denied" });
  assert.deepEqual(sent, {
    url: "https://api.example/ops/approvals/approval%2F1",
    method: "POST",
    body: { decision: "deny" },
  });
});

test("sendChat reports malformed responses without exposing response content", async () => {
  const client = createApiClient({
    apiBaseUrl: "https://api.example",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          answer: "private provider detail",
          trace: "not-an-array",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });

  await assert.rejects(
    client.sendChat({ userId: "browser-user", message: "Check alerts" }),
    (error: unknown) =>
      error instanceof ApiClientError &&
      !error.message.includes("private provider detail"),
  );
});

test("sendChat translates network failures to an actionable safe message", async () => {
  const client = createApiClient({
    apiBaseUrl: "https://api.example",
    fetchImpl: async () => {
      throw new TypeError("provider key=must-not-be-shown");
    },
  });

  await assert.rejects(
    client.sendChat({ userId: "browser-user", message: "Check alerts" }),
    (error: unknown) =>
      error instanceof ApiClientError &&
      error.message.includes("CORS") &&
      !error.message.includes("provider key"),
  );
});
