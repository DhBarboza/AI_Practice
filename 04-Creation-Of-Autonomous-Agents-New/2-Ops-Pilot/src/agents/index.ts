import {
  createPlanAndExecuteStrategy,
  planAndExecuteStrategy,
} from "./plan-and-execute.js";
import { createReactStrategy, reactStrategy } from "./react.js";
import type { OpsStore } from "./store.js";
import type { ReasoningStrategy } from "./types.js";
import type { MemoryStore } from "../memory/memory-store.js";
import { createTeamStrategy, teamStrategy } from "../team/team-graph.js";

export function createAgentRegistry(
  store?: OpsStore,
  memoryStore?: MemoryStore,
): ReadonlyMap<string, ReasoningStrategy> {
  const react = store || memoryStore
    ? createReactStrategy({
        ...(store ? { createStore: () => store } : {}),
        ...(memoryStore ? { memoryStore } : {}),
      })
    : reactStrategy;
  const planAndExecute = store || memoryStore
    ? createPlanAndExecuteStrategy({
        ...(store ? { createStore: () => store } : {}),
        ...(memoryStore ? { memoryStore } : {}),
      })
    : planAndExecuteStrategy;
  const team = store
    ? createTeamStrategy({ createStore: () => store })
    : teamStrategy;

  return new Map([
    [react.name, react],
    [planAndExecute.name, planAndExecute],
    [team.name, team],
  ]);
}

export const agentRegistry = createAgentRegistry();

export {
  createProductionGraph,
  ProductionGraphInputSchema,
  ROUTER_SYSTEM_PROMPT,
} from "./production-graph.js";
export type {
  ProductionGraph,
  ProductionGraphDependencies,
  ProductionGraphInput,
  ProductionGraphRoute,
  RouteClassifier,
} from "./production-graph.js";
export type {
  ApprovalContext,
  ApprovalIntentOutcome,
  ApprovalIntentProposal,
  ApprovalRequestContext,
} from "./types.js";
