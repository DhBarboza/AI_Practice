import { z } from "zod";
import {
  ContextMetricsSchema,
  ContextSourceTextsSchema,
} from "../context/tokens.js";

export const AlertStatusSchema = z.enum(["firing", "resolved"]);
export const AlertFilterStatusSchema = z.enum(["firing", "resolved", "all"]);
export const AlertSeveritySchema = z.enum(["critical", "warning", "info"]);
export const ServiceTierSchema = z.enum(["tier-1", "tier-2", "tier-3"]);
export const IncidentSeveritySchema = z.enum([
  "critical",
  "high",
  "medium",
  "low",
]);
export const IncidentStatusSchema = z.enum(["open", "resolved"]);
export const IncidentFilterSchema = z.enum(["open", "resolved", "all"]);

export const ServiceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    team: z.string().min(1),
    environment: z.string().min(1),
    tier: ServiceTierSchema,
  })
  .strict();

export const AlertSchema = z
  .object({
    id: z.string().min(1),
    service: z.string().min(1),
    title: z.string().min(1),
    severity: AlertSeveritySchema,
    status: AlertStatusSchema,
  })
  .strict();

export const IncidentSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    service: z.string().min(1),
    severity: IncidentSeveritySchema,
    status: IncidentStatusSchema,
    resolvedAt: z.string().datetime().nullable(),
    summary: z.string().nullable(),
  })
  .strict();

export const RunbookSchema = z
  .object({
    service: z.string().min(1),
    title: z.string().min(1),
    content: z.string().min(1),
  })
  .strict();

export const OpenIncidentInputSchema = z
  .object({
    title: z.string().trim().min(1),
    service: z.string().trim().min(1),
    severity: IncidentSeveritySchema,
  })
  .strict();

export const ResolveIncidentInputSchema = z
  .object({ id: z.string().trim().min(1) })
  .strict();

export const ApprovalOperationSchema = z.enum([
  "open_incident",
  "resolve_incident",
]);

export const ApprovalIntentProposalSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("open_incident"),
      arguments: OpenIncidentInputSchema,
    })
    .strict(),
  z
    .object({
      operation: z.literal("resolve_incident"),
      arguments: ResolveIncidentInputSchema,
    })
    .strict(),
]);

export const ApprovalIntentOutcomeSchema = z
  .object({
    kind: z.enum(["pending", "blocked"]),
    approvalId: z.string().trim().min(1).optional(),
    summary: z.string().trim().min(1),
  })
  .strict();

export type ApprovalIntentProposal = z.infer<
  typeof ApprovalIntentProposalSchema
>;
export type ApprovalIntentOutcome = z.infer<
  typeof ApprovalIntentOutcomeSchema
>;
export type ApprovalIntentRecorder = (input: {
  requestId: string;
  conversationId: string;
} & ApprovalIntentProposal) => Promise<ApprovalIntentOutcome>;

const ApprovalIntentRecorderSchema = z.custom<ApprovalIntentRecorder>(
  (value) => typeof value === "function",
);

export const ApprovalRequestContextSchema = z
  .object({
    requestId: z.string().trim().min(1),
    recordIntent: ApprovalIntentRecorderSchema,
  })
  .strict();

export const ApprovalContextSchema = ApprovalRequestContextSchema.extend({
  conversationId: z.string().trim().min(1),
});

export type ApprovalRequestContext = z.infer<
  typeof ApprovalRequestContextSchema
>;
export type ApprovalContext = z.infer<typeof ApprovalContextSchema>;

export const ReasoningInputSchema = z
  .object({
    input: z.string().trim().min(1),
    maxIterations: z.number().int().positive(),
    userId: z.string().trim().min(1).optional(),
    contextSources: ContextSourceTextsSchema.optional(),
    approvalContext: ApprovalContextSchema.optional(),
  })
  .strict();

export const RouteDecisionSchema = z
  .object({
    route: z.enum(["react", "plan-and-execute", "reflect", "team"]),
    reason: z.string().trim().min(1),
  })
  .strict();
export type RouteDecision = z.infer<typeof RouteDecisionSchema>;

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
    tool: z.string().min(1),
    args: z.record(z.string(), z.unknown()),
  })
  .strict();

const ObservationTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.literal("observation"),
    tool: z.string().min(1),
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

export const FallbackTraceEventSchema = BaseTraceEventSchema
  .extend({
    type: z.literal("fallback"),
    primaryModel: z.string().trim().min(1),
    fallbackModel: z.string().trim().min(1),
    failureCategory: z.literal("primary_exhausted"),
  })
  .strict();
export type FallbackTraceEvent = z.infer<typeof FallbackTraceEventSchema>;

export const RouteTraceEventSchema = BaseTraceEventSchema
  .extend({
    node: z.literal("router"),
    type: z.literal("route"),
    route: z.enum(["react", "plan-and-execute", "reflect", "team"]),
    reason: z.string().trim().min(1),
    override: z.boolean().optional(),
  })
  .strict();

export const TeamHandoffTraceEventSchema = BaseTraceEventSchema
  .extend({
    node: z.literal("team-supervisor"),
    type: z.literal("handoff"),
    source: z.literal("supervisor"),
    destination: z.enum(["analyst", "planner", "executor"]),
    brief: z.string().trim().min(1),
  })
  .strict();

export const TraceEventSchema = z.discriminatedUnion("type", [
  ContentTraceEventSchema,
  ActionTraceEventSchema,
  ObservationTraceEventSchema,
  SummarizeTraceEventSchema,
  FallbackTraceEventSchema,
  RouteTraceEventSchema,
  TeamHandoffTraceEventSchema,
]);

export const ReasoningResultSchema = z
  .object({
    answer: z.string(),
    trace: z.array(TraceEventSchema),
    metrics: z
      .object({
        llmCalls: z.number().int().nonnegative(),
        latencyMs: z.number().nonnegative(),
        modelUsed: z.string().trim().min(1).optional(),
        ...ContextMetricsSchema.shape,
      })
      .strict(),
  })
  .strict();

export type AlertStatus = "firing" | "resolved";
export type AlertFilterStatus = z.infer<typeof AlertFilterStatusSchema>;
export type AlertSeverity = "critical" | "warning" | "info";
export type ServiceTier = z.infer<typeof ServiceTierSchema>;
export type IncidentSeverity = "critical" | "high" | "medium" | "low";
export type IncidentFilter = z.infer<typeof IncidentFilterSchema>;

export type Service = z.infer<typeof ServiceSchema>;
export type Alert = z.infer<typeof AlertSchema>;
export type Incident = z.infer<typeof IncidentSchema>;
export type Runbook = z.infer<typeof RunbookSchema>;
export type TraceEvent = z.infer<typeof TraceEventSchema>;
export type TeamHandoffTraceEvent = z.infer<
  typeof TeamHandoffTraceEventSchema
>;
export type ReasoningInput = z.infer<typeof ReasoningInputSchema>;

export type ReasoningMetrics = z.infer<
  typeof ReasoningResultSchema.shape.metrics
>;

export interface ReasoningResult {
  answer: string;
  trace: TraceEvent[];
  metrics: ReasoningMetrics;
}

export interface ReasoningStrategy {
  name: string;
  run(input: ReasoningInput): Promise<ReasoningResult>;
}

export function assertValidReasoningInput(input: ReasoningInput): void {
  ReasoningInputSchema.parse(input);
}
