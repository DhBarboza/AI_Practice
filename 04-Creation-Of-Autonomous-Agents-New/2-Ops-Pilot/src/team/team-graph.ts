import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";
import {
  aggregateContextMetrics,
} from "../context/tokens.js";
import type { UsageObservation } from "../context/tokens.js";
import { MemoryOpsStore } from "../agents/store.js";
import type { OpsStore } from "../agents/store.js";
import {
  createModel,
  getModelUsageCheckpoint,
  getModelUsedSince,
} from "../agents/model.js";
import type { ResilientChatModel } from "../agents/model.js";
import {
  assertValidReasoningInput,
  ReasoningResultSchema,
  TeamHandoffTraceEventSchema,
  TraceEventSchema,
} from "../agents/types.js";
import type {
  ReasoningInput,
  ReasoningResult,
  ReasoningStrategy,
  TraceEvent,
} from "../agents/types.js";
import { contextSourcesForInput } from "../agents/helpers.js";
import {
  createInitialTeamBlackboard,
  TeamBlackboardSchema,
  TeamRoleResultSchema,
  TeamSupervisorDecisionSchema,
} from "./types.js";
import type {
  TeamBlackboard,
  TeamRole,
  TeamRoleResult,
  TeamSupervisorDecision,
} from "./types.js";
import {
  createTeamRoleRunners,
} from "./roles.js";
import type {
  TeamRoleExecution,
  TeamRoleRunnerDependencies,
  TeamRoleRunners,
} from "./roles.js";

export interface TeamStrategyDependencies {
  createStore?: () => OpsStore;
  modelFactory?: () => ResilientChatModel;
  roleRunners?: TeamRoleRunners;
}

const RoleExecutionSchema = z
  .object({
    result: TeamRoleResultSchema,
    trace: z.array(TraceEventSchema),
    llmCalls: z.number().int().nonnegative(),
  })
  .strict();

const GraphState = Annotation.Root({
  blackboard: Annotation<TeamBlackboard>({
    reducer: (_current, update) => update,
  }),
  decision: Annotation<TeamSupervisorDecision | null>({
    reducer: (_current, update) => update,
    default: () => null,
  }),
  brief: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  terminalSummary: Annotation<string | null>({
    reducer: (_current, update) => update,
    default: () => null,
  }),
  trace: Annotation<TraceEvent[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  llmCalls: Annotation<number>({
    reducer: (current, update) => current + update,
    default: () => 0,
  }),
  answer: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
});

export interface TeamGraphResult {
  answer: string;
  blackboard: TeamBlackboard;
  trace: TraceEvent[];
  llmCalls: number;
}

function appendRoleResult(
  blackboard: TeamBlackboard,
  result: TeamRoleResult,
): { blackboard: TeamBlackboard; terminalSummary: string | null } {
  if (result.role === "analyst") {
    return {
      blackboard: TeamBlackboardSchema.parse({
        ...blackboard,
        findings: [...blackboard.findings, ...result.findings],
        uncertainties: [...blackboard.uncertainties, ...result.uncertainties],
      }),
      terminalSummary: null,
    };
  }
  if (result.role === "planner") {
    return {
      blackboard: TeamBlackboardSchema.parse({
        ...blackboard,
        plan: [...blackboard.plan, ...result.plan],
      }),
      terminalSummary: null,
    };
  }

  const pending = result.outcomes.some(
    ({ status }) => status === "pending_approval",
  );
  const blocked = result.outcomes.some(
    ({ status }) => status === "blocked" || status === "failed",
  );
  return {
    blackboard: TeamBlackboardSchema.parse({
      ...blackboard,
      operationOutcomes: [
        ...blackboard.operationOutcomes,
        ...result.outcomes,
      ],
      approvalPending: pending,
      status: pending ? "pending_approval" : blocked ? "partial" : "running",
    }),
    terminalSummary: result.summary,
  };
}

function roleMatches(role: TeamRole, result: TeamRoleResult): boolean {
  return role === result.role;
}

export function createTeamGraph(runners: TeamRoleRunners) {
  async function supervisorNode(state: typeof GraphState.State) {
    const blackboard = TeamBlackboardSchema.parse(state.blackboard);
    if (blackboard.status !== "running") {
      throw new Error("The team supervisor cannot continue a terminal workflow.");
    }
    const decision = TeamSupervisorDecisionSchema.parse(
      await runners.supervisor(blackboard),
    );
    if (blackboard.handoffCount >= 8 && decision.next !== "finish") {
      throw new Error("The team handoff limit has been reached.");
    }
    return { decision, llmCalls: 1 };
  }

  async function handoffNode(state: typeof GraphState.State) {
    const blackboard = TeamBlackboardSchema.parse(state.blackboard);
    const decision = TeamSupervisorDecisionSchema.parse(state.decision);
    if (decision.next === "finish") {
      throw new Error("A finish decision cannot create a handoff.");
    }
    if (blackboard.handoffCount >= 8) {
      throw new Error("The team handoff limit has been reached.");
    }

    const event = TeamHandoffTraceEventSchema.parse({
      node: "team-supervisor",
      type: "handoff",
      source: "supervisor",
      destination: decision.next,
      brief: decision.brief,
    });
    const updatedBlackboard = TeamBlackboardSchema.parse({
      ...blackboard,
      handoffCount: blackboard.handoffCount + 1,
    });
    return {
      blackboard: updatedBlackboard,
      brief: decision.brief,
      trace: [event],
    };
  }

  async function roleNode(
    state: typeof GraphState.State,
    role: TeamRole,
  ) {
    const blackboard = TeamBlackboardSchema.parse(state.blackboard);
    const execution: TeamRoleExecution = RoleExecutionSchema.parse(
      await runners[role]({ blackboard, brief: state.brief }),
    );
    if (!roleMatches(role, execution.result)) {
      throw new Error(`The ${role} runner returned a mismatched role result.`);
    }
    const update = appendRoleResult(blackboard, execution.result);
    return {
      blackboard: update.blackboard,
      terminalSummary: update.terminalSummary,
      trace: execution.trace,
      llmCalls: execution.llmCalls,
    };
  }

  async function finishNode(state: typeof GraphState.State) {
    const blackboard = TeamBlackboardSchema.parse(state.blackboard);
    const decision = TeamSupervisorDecisionSchema.parse(state.decision);
    const status =
      blackboard.status === "running"
        ? blackboard.handoffCount >= 8
          ? "partial"
          : "finished"
        : blackboard.status;
    const finalBlackboard = TeamBlackboardSchema.parse({
      ...blackboard,
      status,
    });
    const summary =
      status === "finished"
        ? decision.brief
        : state.terminalSummary ?? decision.brief;
    const answer =
      status === "pending_approval"
        ? `Pending approval: ${summary}`
        : status === "partial"
          ? `Partial result: ${summary}`
          : summary;
    return { blackboard: finalBlackboard, answer };
  }

  const graph = new StateGraph(GraphState)
    .addNode("supervisor", supervisorNode)
    .addNode("handoff", handoffNode)
    .addNode("analyst", (state) => roleNode(state, "analyst"))
    .addNode("planner", (state) => roleNode(state, "planner"))
    .addNode("executor", (state) => roleNode(state, "executor"))
    .addNode("finish", finishNode)
    .addEdge(START, "supervisor")
    .addConditionalEdges(
      "supervisor",
      (state) => {
        const decision = TeamSupervisorDecisionSchema.parse(state.decision);
        return decision.next === "finish" ? "finish" : "handoff";
      },
      { finish: "finish", handoff: "handoff" },
    )
    .addConditionalEdges(
      "handoff",
      (state) => {
        const next = TeamSupervisorDecisionSchema.parse(state.decision).next;
        if (next === "finish") {
          throw new Error("A finish decision cannot create a handoff.");
        }
        return next;
      },
      { analyst: "analyst", planner: "planner", executor: "executor" },
    )
    .addConditionalEdges(
      "analyst",
      (state) =>
        TeamBlackboardSchema.parse(state.blackboard).status === "running"
          ? "supervisor"
          : "finish",
      { supervisor: "supervisor", finish: "finish" },
    )
    .addConditionalEdges(
      "planner",
      (state) =>
        TeamBlackboardSchema.parse(state.blackboard).status === "running"
          ? "supervisor"
          : "finish",
      { supervisor: "supervisor", finish: "finish" },
    )
    .addConditionalEdges(
      "executor",
      (state) =>
        TeamBlackboardSchema.parse(state.blackboard).status === "running"
          ? "supervisor"
          : "finish",
      { supervisor: "supervisor", finish: "finish" },
    )
    .addEdge("finish", END)
    .compile();

  return {
    async invoke(initialBlackboard: TeamBlackboard): Promise<TeamGraphResult> {
      const state = await graph.invoke(
        {
          blackboard: TeamBlackboardSchema.parse(initialBlackboard),
          decision: null,
          brief: "",
          terminalSummary: null,
          trace: [],
          llmCalls: 0,
          answer: "",
        },
        { recursionLimit: 40 },
      );
      return {
        answer: z.string().trim().min(1).parse(state.answer),
        blackboard: TeamBlackboardSchema.parse(state.blackboard),
        trace: state.trace.map((event) => TraceEventSchema.parse(event)),
        llmCalls: z.number().int().nonnegative().parse(state.llmCalls),
      };
    },
  };
}

export function createTeamStrategy(
  dependencies: TeamStrategyDependencies = {},
): ReasoningStrategy {
  return {
    name: "team",
    async run(input: ReasoningInput): Promise<ReasoningResult> {
      assertValidReasoningInput(input);
      const startedAt = performance.now();
      const modelUsageCheckpoint = getModelUsageCheckpoint();
      const contextSources = contextSourcesForInput(input);
      const store = dependencies.createStore?.() ?? new MemoryOpsStore();
      const runnerDependencies: TeamRoleRunnerDependencies = {
        store,
        maxIterations: input.maxIterations,
        ...(input.approvalContext
          ? { approvalContext: input.approvalContext }
          : {}),
        ...(dependencies.modelFactory
          ? { modelFactory: dependencies.modelFactory }
          : {}),
      };
      const runners =
        dependencies.roleRunners ?? createTeamRoleRunners(runnerDependencies);
      const result = await createTeamGraph(runners).invoke(
        createInitialTeamBlackboard(input.input),
      );
      const observations = Array.from(
        { length: result.llmCalls },
        (): UsageObservation => ({
          inputTokens: null,
          sources: contextSources,
        }),
      );
      const modelUsed = getModelUsedSince(modelUsageCheckpoint);

      return ReasoningResultSchema.parse({
        answer: result.answer,
        trace: result.trace,
        metrics: {
          llmCalls: result.llmCalls,
          latencyMs: Math.max(0, performance.now() - startedAt),
          ...(modelUsed ? { modelUsed } : {}),
          ...aggregateContextMetrics(observations),
        },
      });
    },
  };
}

export const teamStrategy = createTeamStrategy();
