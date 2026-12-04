import { z } from "zod";
import {
  ApprovalDecisionSchema,
  ApprovalIntentCreateSchema,
  ApprovalDecisionResultSchema,
  ApprovalIntentRequestSchema,
} from "../store/approval-store.js";
import type {
  ApprovalDecision,
  ApprovalIntentRecord,
  ApprovalStore,
} from "../store/approval-store.js";
import type { ApprovalDecisionResult } from "../store/approval-store.js";

const ApprovalIdSchema = z.string().trim().min(1);

export class UnknownApprovalError extends Error {
  constructor() {
    super("Approval not found.");
    this.name = "UnknownApprovalError";
  }
}

export class ApprovalConflictError extends Error {
  constructor() {
    super("Approval has already reached the opposite terminal decision.");
    this.name = "ApprovalConflictError";
  }
}

export class ApprovalService {
  constructor(private readonly store: ApprovalStore) {}

  createIntent(input: unknown): ApprovalIntentRecord {
    return this.persistIntent(this.prepareIntent(input));
  }

  prepareIntent(input: unknown) {
    const parsed = ApprovalIntentRequestSchema.parse(input);
    const summary =
      parsed.operation === "open_incident"
        ? `Open a ${parsed.arguments.severity}-severity incident for ${parsed.arguments.service}: ${parsed.arguments.title}`
        : `Resolve incident ${parsed.arguments.id}`;

    return ApprovalIntentCreateSchema.parse({
      ...parsed,
      summary,
    });
  }

  persistIntent(input: unknown): ApprovalIntentRecord {
    return this.store.createApprovalIntent(ApprovalIntentCreateSchema.parse(input));
  }

  decide(approvalId: string, input: unknown): ApprovalDecisionResult {
    const id = ApprovalIdSchema.parse(approvalId);
    const decision = z
      .object({ decision: ApprovalDecisionSchema })
      .strict()
      .parse(input).decision satisfies ApprovalDecision;
    const result = this.store.decideApproval(id, decision);

    if (result.kind === "not_found") throw new UnknownApprovalError();
    if (result.kind === "conflict") throw new ApprovalConflictError();

    return ApprovalDecisionResultSchema.parse({
      approvalId: result.approvalId,
      status: result.status,
      ...(result.result ? { result: result.result } : {}),
    });
  }
}
