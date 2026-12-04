import { z } from "zod";
import {
  ApprovalIntentProposalSchema,
  ApprovalOperationSchema,
  IncidentSchema,
  OpenIncidentInputSchema,
  ResolveIncidentInputSchema,
} from "../agents/types.js";
import type { Incident } from "../agents/types.js";

export const ApprovalDecisionSchema = z.enum(["approve", "deny"]);
export { ApprovalOperationSchema } from "../agents/types.js";
export const ApprovalIntentSchema = ApprovalIntentProposalSchema;

export const ApprovalIntentRequestSchema = z.discriminatedUnion("operation", [
  z
    .object({
      requestId: z.string().trim().min(1),
      conversationId: z.string().trim().min(1),
      operation: z.literal("open_incident"),
      arguments: OpenIncidentInputSchema,
    })
    .strict(),
  z
    .object({
      requestId: z.string().trim().min(1),
      conversationId: z.string().trim().min(1),
      operation: z.literal("resolve_incident"),
      arguments: ResolveIncidentInputSchema,
    })
    .strict(),
]);

export const ApprovalIntentCreateSchema = z.discriminatedUnion("operation", [
  z
    .object({
      requestId: z.string().trim().min(1),
      conversationId: z.string().trim().min(1),
      operation: z.literal("open_incident"),
      arguments: OpenIncidentInputSchema,
      summary: z.string().trim().min(1),
    })
    .strict(),
  z
    .object({
      requestId: z.string().trim().min(1),
      conversationId: z.string().trim().min(1),
      operation: z.literal("resolve_incident"),
      arguments: ResolveIncidentInputSchema,
      summary: z.string().trim().min(1),
    })
    .strict(),
]);

export const ApprovalIntentRecordSchema = z
  .object({
    approvalId: z.string().trim().min(1),
    requestId: z.string().trim().min(1),
    conversationId: z.string().trim().min(1),
    operation: ApprovalOperationSchema,
    arguments: z.record(z.string(), z.unknown()),
    summary: z.string().trim().min(1),
    status: z.enum(["pending", "approved", "denied"]),
    createdAt: z.string().datetime(),
    decidedAt: z.string().datetime().nullable(),
    result: IncidentSchema.nullable(),
  })
  .strict()
  .superRefine((record, context) => {
    const intent = ApprovalIntentSchema.safeParse({
      operation: record.operation,
      arguments: record.arguments,
    });
    if (!intent.success) {
      context.addIssue({
        code: "custom",
        path: ["arguments"],
        message: "Approval arguments do not match the stored operation.",
      });
    }

    if (record.status === "pending") {
      if (record.decidedAt !== null || record.result !== null) {
        context.addIssue({
          code: "custom",
          path: ["status"],
          message: "Pending approvals cannot have a decision or result.",
        });
      }
      return;
    }

    if (record.decidedAt === null) {
      context.addIssue({
        code: "custom",
        path: ["decidedAt"],
        message: "Terminal approvals require a decision timestamp.",
      });
    }
    if ((record.status === "approved") !== (record.result !== null)) {
      context.addIssue({
        code: "custom",
        path: ["result"],
        message: "Only approved decisions have an operation result.",
      });
    }
  });

export const ApprovalDecisionResultSchema = z
  .object({
    approvalId: z.string().trim().min(1),
    status: z.enum(["approved", "denied"]),
    result: IncidentSchema.optional(),
  })
  .strict()
  .superRefine((decision, context) => {
    if ((decision.status === "approved") !== (decision.result !== undefined)) {
      context.addIssue({
        code: "custom",
        path: ["result"],
        message: "Approved decisions require a result; denied decisions do not.",
      });
    }
  });

export const ApprovalStoreDecisionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not_found") }).strict(),
  z
    .object({
      kind: z.literal("conflict"),
      status: z.enum(["approved", "denied"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("decided"),
      approvalId: z.string().trim().min(1),
      status: z.enum(["approved", "denied"]),
      result: IncidentSchema.optional(),
    })
    .strict(),
]);

export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;
export type ApprovalOperation = z.infer<typeof ApprovalOperationSchema>;
export type ApprovalIntent = z.infer<typeof ApprovalIntentSchema>;
export type ApprovalIntentRequest = z.infer<
  typeof ApprovalIntentRequestSchema
>;
export type ApprovalIntentCreate = z.infer<typeof ApprovalIntentCreateSchema>;
export type ApprovalIntentRecord = z.infer<typeof ApprovalIntentRecordSchema>;
export type ApprovalDecisionResult = z.infer<
  typeof ApprovalDecisionResultSchema
>;
export type ApprovalStoreDecision = z.infer<
  typeof ApprovalStoreDecisionSchema
>;

export interface ApprovalStore {
  createApprovalIntent(
    input: ApprovalIntentCreate,
  ): ApprovalIntentRecord;
  getApproval(approvalId: string): ApprovalIntentRecord | null;
  decideApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): ApprovalStoreDecision;
}

export type { Incident };
