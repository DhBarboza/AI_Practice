import assert from "node:assert/strict";
import test from "node:test";
import type {
  ApprovalDecision,
  ApprovalIntentRecord,
  ApprovalStore,
  ApprovalStoreDecision,
} from "../store/approval-store.js";
import {
  ApprovalConflictError,
  ApprovalService,
  UnknownApprovalError,
} from "./approval-service.js";

class MemoryApprovalStore implements ApprovalStore {
  readonly intents = new Map<string, ApprovalIntentRecord>();
  decisionCalls = 0;

  createApprovalIntent(
    input: Omit<ApprovalIntentRecord, "approvalId" | "createdAt" | "status" | "decidedAt" | "result">,
  ): ApprovalIntentRecord {
    const record: ApprovalIntentRecord = {
      ...input,
      approvalId: "approval-1",
      status: "pending",
      createdAt: "2026-01-02T03:04:05.000Z",
      decidedAt: null,
      result: null,
    };
    this.intents.set(record.approvalId, record);
    return record;
  }

  getApproval(approvalId: string): ApprovalIntentRecord | null {
    return this.intents.get(approvalId) ?? null;
  }

  decideApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): ApprovalStoreDecision {
    this.decisionCalls += 1;
    const record = this.intents.get(approvalId);
    if (!record) return { kind: "not_found" as const };
    if (record.status !== "pending") {
      const requestedStatus =
        decision === "approve" ? "approved" : "denied";
      return record.status === requestedStatus
        ? {
            kind: "decided" as const,
            approvalId,
            status: record.status,
            ...(record.result ? { result: record.result } : {}),
          }
        : { kind: "conflict" as const, status: record.status };
    }

    const status: "approved" | "denied" =
      decision === "approve" ? "approved" : "denied";
    const result =
      decision === "approve"
        ? {
            id: "inc-1",
            title: "Checkout outage",
            service: "Checkout",
            severity: "high" as const,
            status: "open" as const,
            resolvedAt: null,
            summary: null,
          }
        : null;
    this.intents.set(approvalId, {
      ...record,
      status,
      decidedAt: "2026-01-02T03:05:05.000Z",
      result,
    });
    return {
      kind: "decided" as const,
      approvalId,
      status,
      ...(result ? { result } : {}),
    };
  }
}

test("approval service derives a safe summary from validated operation arguments", () => {
  const store = new MemoryApprovalStore();
  const service = new ApprovalService(store);

  const approval = service.createIntent({
    requestId: "req-1",
    conversationId: "conv-1",
    operation: "open_incident",
    arguments: {
      title: "Checkout outage",
      service: "Checkout",
      severity: "high",
    },
  });

  assert.equal(approval.summary, "Open a high-severity incident for Checkout: Checkout outage");
  assert.equal(approval.status, "pending");
  assert.equal(approval.requestId, "req-1");
});

test("approval service approves once and returns the saved result for identical retries", () => {
  const store = new MemoryApprovalStore();
  const service = new ApprovalService(store);
  service.createIntent({
    requestId: "req-1",
    conversationId: "conv-1",
    operation: "open_incident",
    arguments: {
      title: "Checkout outage",
      service: "Checkout",
      severity: "high",
    },
  });

  const first = service.decide("approval-1", { decision: "approve" });
  const retry = service.decide("approval-1", { decision: "approve" });

  assert.deepEqual(retry, first);
  assert.equal(first.status, "approved");
  assert.equal(first.result?.id, "inc-1");
  assert.equal(store.decisionCalls, 2);
});

test("approval service denies without a result and rejects opposite terminal decisions", () => {
  const store = new MemoryApprovalStore();
  const service = new ApprovalService(store);
  service.createIntent({
    requestId: "req-1",
    conversationId: "conv-1",
    operation: "resolve_incident",
    arguments: { id: "inc-42" },
  });

  assert.deepEqual(service.decide("approval-1", { decision: "deny" }), {
    approvalId: "approval-1",
    status: "denied",
  });
  assert.throws(
    () => service.decide("approval-1", { decision: "approve" }),
    ApprovalConflictError,
  );
});

test("approval service rejects unknown IDs and malformed decisions", () => {
  const service = new ApprovalService(new MemoryApprovalStore());

  assert.throws(
    () => service.decide("approval-missing", { decision: "approve" }),
    UnknownApprovalError,
  );
  assert.throws(
    () =>
      service.decide("approval-missing", {
        decision: "approve",
        operation: "open_incident",
      }),
  );
});
