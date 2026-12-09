import { HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { z } from "zod";
import {
  ApprovalIntentOutcomeSchema,
  IncidentSchema,
} from "../agents/types.js";
import type { ApprovalContext, TraceEvent } from "../agents/types.js";
import type { ResilientChatModel } from "../agents/model.js";
import {
  createModel,
  withModelNode,
} from "../agents/model.js";
import {
  countAiMessages,
  lastText,
  messageUsageObservations,
  toTrace,
} from "../agents/helpers.js";
import type { OpsStore } from "../agents/store.js";
import {
  TeamAnalystResultSchema,
  TeamFinishDecisionSchema,
  TeamPlannerResultSchema,
  TeamRoleResultSchema,
  TeamSupervisorDecisionSchema,
} from "./types.js";
import type {
  TeamBlackboard,
  TeamOperationOutcome,
  TeamRoleResult,
  TeamSupervisorDecision,
} from "./types.js";
import { createTeamRoleTools } from "./tools.js";

export const TEAM_SUPERVISOR_SYSTEM_PROMPT = `You are the OpsPilot team supervisor.
Choose exactly one next role (analyst, planner, executor) or finish. Give a concise,
non-empty brief for the selected role; when finishing, brief is the final answer.
Use the shared blackboard as the source of truth. Dispatch the analyst for factual
read-only investigation, the planner for a tool-free sequence of work, and the
executor only for supported incident operations. Never claim that pending, blocked,
failed, or unperformed work succeeded. At eight role dispatches, only finish is allowed.`;

export const TEAM_ANALYST_SYSTEM_PROMPT = `Você é o ANALISTA do plantão. Sua única tarefa é produzir um briefing FACTUAL do
estado atual, usando as ferramentas de leitura. Liste: alertas disparando (com data e severidade),
incidentes recentes (abertos e resolvidos), runbooks relevantes, status dos provedores
e lacunas/fatos conhecidos do time.
NÃO proponha soluções.
NÃO abra nem resolva nada.
Formato: tópicos telegráficos. Seja cético: se um dado não está nas observações, não
afirme.`;

const TEAM_ANALYST_RESULT_PROMPT = `${TEAM_ANALYST_SYSTEM_PROMPT}
Return only the validated analyst result with role "analyst", factual findings, and
uncertainties. Do not include a plan or proposed action.`;

export const TEAM_PLANNER_SYSTEM_PROMPT = `You are the OpsPilot incident planner.
Create a concise, ordered plan from the shared blackboard and supervisor brief.
You have no tools and must not claim that any operation was performed.`;

export const TEAM_EXECUTOR_SYSTEM_PROMPT = `You are the OpsPilot incident executor.
Use only the incident tools provided. Follow their normal validation and approval
workflow; never bypass approval or claim an operation succeeded unless its tool
result confirms it. Stop and report accurately when an operation is pending,
blocked, or fails. Do not perform unrelated actions.`;

export interface TeamRoleInput {
  blackboard: TeamBlackboard;
  brief: string;
}

export interface TeamRoleExecution {
  result: TeamRoleResult;
  trace: TraceEvent[];
  llmCalls: number;
}

export interface TeamRoleRunners {
  supervisor(blackboard: TeamBlackboard): Promise<TeamSupervisorDecision>;
  analyst(input: TeamRoleInput): Promise<TeamRoleExecution>;
  planner(input: TeamRoleInput): Promise<TeamRoleExecution>;
  executor(input: TeamRoleInput): Promise<TeamRoleExecution>;
}

export interface TeamRoleRunnerDependencies {
  store: OpsStore;
  maxIterations: number;
  approvalContext?: ApprovalContext;
  modelFactory?: () => ResilientChatModel;
}

function blackboardAsText(blackboard: TeamBlackboard): string {
  return JSON.stringify(blackboard, null, 2);
}

function roleRequestAsText({ blackboard, brief }: TeamRoleInput): string {
  return `Supervisor brief:\n${brief}\n\nShared blackboard:\n${blackboardAsText(blackboard)}`;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return String(content ?? "");
  return content
    .map((part: unknown) =>
      typeof part === "object" && part !== null && "text" in part
        ? String(part.text)
        : String(part),
    )
    .join("\n");
}

function parseJsonContent(content: unknown): unknown | undefined {
  if (typeof content !== "string") return undefined;
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return undefined;
  }
}

function operationOutcomesFromMessages(
  messages: readonly BaseMessage[],
): TeamOperationOutcome[] {
  const outcomes: TeamOperationOutcome[] = [];

  for (const message of messages) {
    if (!(message instanceof ToolMessage)) continue;
    const operation = message.name;
    if (operation !== "open_incident" && operation !== "resolve_incident") {
      continue;
    }

    const parsed = parseJsonContent(message.content);
    const approval = ApprovalIntentOutcomeSchema.safeParse(parsed);
    if (approval.success) {
      outcomes.push({
        operation,
        status: approval.data.kind === "pending" ? "pending_approval" : "blocked",
        summary: approval.data.summary,
        ...(approval.data.approvalId
          ? { approvalId: approval.data.approvalId }
          : {}),
      });
      continue;
    }

    const incident = IncidentSchema.safeParse(parsed);
    if (incident.success && message.status !== "error") {
      outcomes.push({
        operation,
        status: "completed",
        summary: `${operation} returned incident ${incident.data.id} with status ${incident.data.status}.`,
      });
      continue;
    }

    outcomes.push({
      operation,
      status: "failed",
      summary: "The incident tool did not return a validated operation result.",
    });
  }

  return outcomes;
}

async function runToolRole(
  role: "analyst" | "executor",
  input: TeamRoleInput,
  dependencies: TeamRoleRunnerDependencies,
  modelFactory: () => ResilientChatModel,
): Promise<{ messages: BaseMessage[]; trace: TraceEvent[]; llmCalls: number }> {
  let toolCalls = 0;
  const roleTools = createTeamRoleTools(
    dependencies.store,
    dependencies.approvalContext,
    fetch,
    () => {
      if (toolCalls >= dependencies.maxIterations) return false;
      toolCalls += 1;
      return true;
    },
  )[role];
  const agent = createReactAgent({
    llm: modelFactory(),
    tools: [...roleTools],
  });
  const systemPrompt =
    role === "analyst"
      ? TEAM_ANALYST_SYSTEM_PROMPT
      : TEAM_EXECUTOR_SYSTEM_PROMPT;
  const messages = (
    await withModelNode(`team-${role}`, () =>
      agent.invoke(
        {
          messages: [
            new SystemMessage(systemPrompt),
            new HumanMessage(roleRequestAsText(input)),
          ],
        },
        { recursionLimit: 2 * dependencies.maxIterations + 3 },
      ),
    )
  ).messages;

  return {
    messages,
    trace: toTrace(messages, `team-${role}`),
    llmCalls: countAiMessages(messages),
  };
}

export function createTeamRoleRunners(
  dependencies: TeamRoleRunnerDependencies,
): TeamRoleRunners {
  const modelFactory = dependencies.modelFactory ?? createModel;

  return {
    async supervisor(blackboard) {
      const schema =
        blackboard.handoffCount >= 8
          ? TeamFinishDecisionSchema
          : TeamSupervisorDecisionSchema;
      const decision = await withModelNode("team-supervisor", () =>
        modelFactory()
          .withStructuredOutput(schema)
          .invoke([
            ["system", TEAM_SUPERVISOR_SYSTEM_PROMPT],
            ["user", blackboardAsText(blackboard)],
          ]),
      );
      return schema.parse(decision);
    },

    async analyst(input) {
      const roleRun = await runToolRole(
        "analyst",
        input,
        dependencies,
        modelFactory,
      );
      const result = await withModelNode("team-analyst", () =>
        modelFactory()
          .withStructuredOutput(TeamAnalystResultSchema)
          .invoke([
            ["system", TEAM_ANALYST_RESULT_PROMPT],
            ["user", lastText(roleRun.messages)],
          ]),
      );
      return {
        result: TeamRoleResultSchema.parse(result),
        trace: roleRun.trace,
        llmCalls: roleRun.llmCalls + 1,
      };
    },

    async planner(input) {
      const generated = await withModelNode("team-planner", () =>
        modelFactory()
          .withStructuredOutput(TeamPlannerResultSchema)
          .invoke([
            ["system", TEAM_PLANNER_SYSTEM_PROMPT],
            ["user", roleRequestAsText(input)],
          ]),
      );
      const result = TeamRoleResultSchema.parse(generated);
      return {
        result,
        trace: [
          {
            node: "team-planner",
            type: "plan",
            content:
              result.role === "planner" ? result.plan.join("\n") : "",
          },
        ],
        llmCalls: 1,
      };
    },

    async executor(input) {
      const roleRun = await runToolRole(
        "executor",
        input,
        dependencies,
        modelFactory,
      );
      const summary = lastText(roleRun.messages);
      const result = TeamRoleResultSchema.parse({
        role: "executor",
        summary,
        outcomes: operationOutcomesFromMessages(roleRun.messages),
      });
      return {
        result,
        trace: roleRun.trace,
        llmCalls: roleRun.llmCalls,
      };
    },
  };
}
