import { z } from "zod";

const ConversationIdSchema = z.string().trim().min(1);
const RequestIdSchema = z.string().trim().min(1);
const ApprovalIdSchema = z.string().trim().min(1);

const ContextBreakdownSourcesSchema = z
  .object({
    currentMessage: z.number().int().nonnegative(),
    conversationHistory: z.number().int().nonnegative(),
    recalledMemories: z.number().int().nonnegative(),
    agentInstructions: z.number().int().nonnegative(),
    operationalToolContext: z.number().int().nonnegative(),
  })
  .strict();

const ContextBreakdownSchema = z
  .object({
    estimated: z.literal(true),
    total: z.number().int().nonnegative(),
    sources: ContextBreakdownSourcesSchema,
  })
  .strict()
  .superRefine((breakdown, context) => {
    const sourceTotal = Object.values(breakdown.sources).reduce(
      (total, count) => total + count,
      0,
    );
    if (breakdown.total !== sourceTotal) {
      context.addIssue({
        code: "custom",
        path: ["total"],
        message: "Total must equal the sum of source estimates.",
      });
    }
  });

export const ChatMetricsSchema = z
  .object({
    llmCalls: z.number().int().nonnegative(),
    latencyMs: z.number().nonnegative(),
    modelUsed: z.string().trim().min(1).optional(),
    promptTokens: z.number().int().nonnegative().nullable(),
    contextBreakdown: ContextBreakdownSchema,
    historyMessages: z.number().int().nonnegative().max(15),
  })
  .strict();

const BaseTraceEventSchema = z.object({
  node: z.string().trim().min(1),
});

const ContentTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.enum(["thought", "plan", "critique", "answer"]),
    content: z.string(),
  })
  .strict();

const ActionTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.literal("action"),
    tool: z.string().trim().min(1),
    args: z.record(z.string(), z.unknown()),
  })
  .strict();

const ObservationTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.literal("observation"),
    tool: z.string().trim().min(1),
    content: z.string(),
  })
  .strict();

const SummarizeTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.literal("summarize"),
    messagesSummarized: z.number().int().positive(),
    estimatedTokens: z.number().int().nonnegative(),
  })
  .strict();

const FallbackTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.literal("fallback"),
    primaryModel: z.string().trim().min(1),
    fallbackModel: z.string().trim().min(1),
    failureCategory: z.literal("primary_exhausted"),
  })
  .strict();

const RouteTraceEventSchema = BaseTraceEventSchema
  .extend({
    node: z.literal("router"),
    type: z.literal("route"),
    route: z.enum(["react", "plan-and-execute", "reflect"]),
    reason: z.string().trim().min(1),
    override: z.boolean().optional(),
  })
  .strict();

const TeamHandoffTraceEventSchema = BaseTraceEventSchema
  .extend({
    node: z.literal("team-supervisor"),
    type: z.literal("handoff"),
    source: z.literal("supervisor"),
    destination: z.enum(["analyst", "planner", "executor"]),
    brief: z.string().trim().min(1),
  })
  .strict();

const KnownTraceEventSchema = z.discriminatedUnion("type", [
  ContentTraceEventSchema,
  ActionTraceEventSchema,
  ObservationTraceEventSchema,
  SummarizeTraceEventSchema,
  FallbackTraceEventSchema,
  RouteTraceEventSchema,
  TeamHandoffTraceEventSchema,
]);

const knownTraceTypes = new Set([
  "thought",
  "plan",
  "critique",
  "answer",
  "action",
  "observation",
  "summarize",
  "fallback",
  "route",
  "handoff",
]);

const UnknownTraceEventSchema = BaseTraceEventSchema.extend({
  type: z.string().trim().min(1),
})
  .passthrough()
  .superRefine((event, context) => {
    if (knownTraceTypes.has(event.type)) {
      context.addIssue({
        code: "custom",
        path: ["type"],
        message: "Known trace event does not match its required shape.",
      });
    }
  });

export const TraceEventSchema = z.union([
  KnownTraceEventSchema,
  UnknownTraceEventSchema,
]);

export const ChatRequestSchema = z
  .object({
    userId: z.string().trim().min(1),
    message: z.string().trim().min(1),
    conversationId: ConversationIdSchema.optional(),
    strategy: z.enum(["react", "plan-and-execute", "reflect", "team"]).optional(),
    reflect: z.boolean().optional(),
  })
  .strict();

export const ChatSuccessResponseSchema = z
  .object({
    requestId: RequestIdSchema,
    answer: z.string(),
    trace: z.array(TraceEventSchema),
    metrics: ChatMetricsSchema,
    conversationId: ConversationIdSchema,
  })
  .strict();

export const ApprovalChatResponseSchema = z
  .object({
    requestId: RequestIdSchema,
    conversationId: ConversationIdSchema,
    approval: z
      .object({
        approvalId: ApprovalIdSchema,
        summary: z.string().trim().min(1),
      })
      .strict(),
    trace: z.array(TraceEventSchema),
    metrics: ChatMetricsSchema,
  })
  .strict();

export const ApprovalDecisionRequestSchema = z
  .object({
    decision: z.enum(["approve", "deny"]),
  })
  .strict();

const IncidentResultSchema = z
  .object({
    id: z.string().trim().min(1),
    title: z.string().trim().min(1),
    service: z.string().trim().min(1),
    severity: z.enum(["critical", "high", "medium", "low"]),
    status: z.enum(["open", "resolved"]),
    resolvedAt: z.string().datetime().nullable(),
    summary: z.string().nullable(),
  })
  .strict();

export const ApprovalDecisionResponseSchema = z
  .object({
    approvalId: ApprovalIdSchema,
    status: z.enum(["approved", "denied"]),
    result: IncidentResultSchema.optional(),
  })
  .strict()
  .superRefine((decision, context) => {
    if (decision.status === "approved" && decision.result === undefined) {
      context.addIssue({
        code: "custom",
        path: ["result"],
        message: "Approved decisions must include the operation result.",
      });
    }
    if (decision.status === "denied" && decision.result !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["result"],
        message: "Denied decisions cannot include an operation result.",
      });
    }
  });

export type ChatMetrics = z.infer<typeof ChatMetricsSchema>;
export type TraceEvent = z.infer<typeof TraceEventSchema>;
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
export type ChatSuccessResponse = z.infer<typeof ChatSuccessResponseSchema>;
export type ApprovalChatResponse = z.infer<typeof ApprovalChatResponseSchema>;
export type ApprovalDecisionRequest = z.infer<
  typeof ApprovalDecisionRequestSchema
>;
export type ApprovalDecisionResponse = z.infer<
  typeof ApprovalDecisionResponseSchema
>;
