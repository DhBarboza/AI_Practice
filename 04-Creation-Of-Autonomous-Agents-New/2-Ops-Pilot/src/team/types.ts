import { z } from "zod";

export const TeamRoleSchema = z.enum(["analyst", "planner", "executor"]);

export const TeamSupervisorDecisionSchema = z
  .object({
    next: z.enum(["analyst", "planner", "executor", "finish"]),
    brief: z.string().trim().min(1),
  })
  .strict();

export const TeamFinishDecisionSchema = z
  .object({
    next: z.literal("finish"),
    brief: z.string().trim().min(1),
  })
  .strict();

export const TeamOperationOutcomeSchema = z
  .object({
    operation: z.enum(["open_incident", "resolve_incident"]),
    status: z.enum(["completed", "pending_approval", "blocked", "failed"]),
    summary: z.string().trim().min(1),
    approvalId: z.string().trim().min(1).optional(),
  })
  .strict();

export const TeamAnalystResultSchema = z
  .object({
    role: z.literal("analyst"),
    findings: z.array(z.string().trim().min(1)),
    uncertainties: z.array(z.string().trim().min(1)),
  })
  .strict();

export const TeamPlannerResultSchema = z
  .object({
    role: z.literal("planner"),
    plan: z.array(z.string().trim().min(1)),
  })
  .strict();

export const TeamExecutorResultSchema = z
  .object({
    role: z.literal("executor"),
    summary: z.string().trim().min(1),
    outcomes: z.array(TeamOperationOutcomeSchema),
  })
  .strict();

export const TeamRoleResultSchema = z.discriminatedUnion("role", [
  TeamAnalystResultSchema,
  TeamPlannerResultSchema,
  TeamExecutorResultSchema,
]);

export const TeamBlackboardStatusSchema = z.enum([
  "running",
  "finished",
  "partial",
  "pending_approval",
]);

export const TeamBlackboardSchema = z
  .object({
    requestContext: z.string().trim().min(1),
    findings: z.array(z.string().trim().min(1)),
    uncertainties: z.array(z.string().trim().min(1)),
    plan: z.array(z.string().trim().min(1)),
    operationOutcomes: z.array(TeamOperationOutcomeSchema),
    handoffCount: z.number().int().min(0).max(8),
    approvalPending: z.boolean(),
    status: TeamBlackboardStatusSchema,
  })
  .strict();

export type TeamRole = z.infer<typeof TeamRoleSchema>;
export type TeamSupervisorDecision = z.infer<
  typeof TeamSupervisorDecisionSchema
>;
export type TeamOperationOutcome = z.infer<typeof TeamOperationOutcomeSchema>;
export type TeamRoleResult = z.infer<typeof TeamRoleResultSchema>;
export type TeamBlackboard = z.infer<typeof TeamBlackboardSchema>;

export function createInitialTeamBlackboard(
  requestContext: string,
): TeamBlackboard {
  return TeamBlackboardSchema.parse({
    requestContext,
    findings: [],
    uncertainties: [],
    plan: [],
    operationOutcomes: [],
    handoffCount: 0,
    approvalPending: false,
    status: "running",
  });
}
