import { z } from "zod";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import {
  aggregateContextMetrics,
  combineContextMetrics,
  ContextMetricsSchema,
  ContextSourceTextsSchema,
  estimateTokens,
} from "../context/tokens.js";
import type { ContextMetrics } from "../context/tokens.js";
import {
  buildContext,
  loadContextBudgets,
  ScoredMemoryCandidateSchema,
} from "../context/context-builder.js";
import type {
  ScoredMemoryCandidate,
  SectionBudget,
} from "../context/context-builder.js";
import {
  ConversationIdSchema,
  ConversationMessageSchema,
  ConversationSummarySchema,
} from "../store/conversation-store.js";
import type {
  ConversationSummary,
  ConversationStore,
} from "../store/conversation-store.js";
import { MemoryUserIdSchema } from "../memory/memory-store.js";
import type { MemoryStore } from "../memory/memory-store.js";
import type { LearningReflector } from "../memory/learning-reflector.js";
import {
  ChatResponseSchema,
  MAX_RECENT_HISTORY_MESSAGES,
  SUMMARY_REFRESH_THRESHOLD,
  UnknownConversationError,
} from "../services/chat-service.js";
import type { ChatResponse } from "../services/chat-service.js";
import {
  ConversationSummaryResultSchema,
  createConversationSummarizer,
  formatConversationSummaryInput,
  SUMMARIZER_PROMPT,
} from "../services/conversation-summarizer.js";
import type {
  ConversationSummarizer,
  ConversationSummaryInput,
} from "../services/conversation-summarizer.js";
import {
  createModel,
  ModelConfigurationError,
  ModelInvocationError,
  ModelUnavailableError,
  runWithIsolatedModelTelemetry,
  runWithModelTelemetry,
  withModelNode,
} from "./model.js";
import type { ResilientChatModel } from "./model.js";
import { planAndExecuteStrategy } from "./plan-and-execute.js";
import { reactStrategy } from "./react.js";
import { withReflection } from "./reflection.js";
import { teamStrategy } from "../team/team-graph.js";
import type {
  ApprovalContext,
  ApprovalRequestContext,
  ReasoningResult,
  ReasoningStrategy,
  RouteDecision,
  TraceEvent,
} from "./types.js";
import {
  ApprovalContextSchema,
  ApprovalRequestContextSchema,
  ReasoningResultSchema,
  RouteDecisionSchema,
  TraceEventSchema,
} from "./types.js";

export const ProductionGraphInputSchema = z
  .object({
    userId: MemoryUserIdSchema,
    message: z.string().trim().min(1),
    conversationId: ConversationIdSchema.optional(),
    strategyOverride: z
      .enum(["react", "plan-and-execute", "reflect", "team"])
      .optional(),
    reflectOverride: z.boolean().optional(),
    approvalRequestContext: ApprovalRequestContextSchema.optional(),
  })
  .strict();

export type ProductionGraphInput = z.infer<typeof ProductionGraphInputSchema>;
export type ProductionGraphRoute = RouteDecision["route"];
export type RouteClassifier = (message: string) => Promise<RouteDecision>;

const ProductionContextSchema = z
  .object({
    prompt: z.string(),
    contextSources: ContextSourceTextsSchema,
    retainedHistory: z.array(ConversationMessageSchema),
    summaryMetrics: ContextMetricsSchema.nullable(),
    summaryLlmCalls: z.number().int().nonnegative(),
  })
  .strict();

const RoutingSchema = z
  .object({
    route: z.enum(["react", "plan-and-execute", "reflect", "team"]),
    reason: z.string().trim().min(1),
    override: z.boolean(),
    llmCalls: z.number().int().nonnegative(),
  })
  .strict();

export const ROUTER_SYSTEM_PROMPT =
  "You are the OpsPilot Strategy Router. Evaluate the user request and choose " +
  "the optimal execution strategy based on this table:\n\n" +
  "| Strategy | Criteria | Example Requests |\n" +
  "|---|---|---|\n" +
  "| `react` | Direct tool execution, single-action lookups, current status checks, alert queries, simple metrics. | \"List all firing alerts\", \"Check health for payment-service\", \"What is the status of inc-42?\" |\n" +
  "| `plan-and-execute` | Multi-step procedures, multi-service diagnostics, sequenced incident actions, dependency resolution. | \"Investigate alert A, check related runbooks, and open an incident if critical\", \"Restart payment service and verify downstream checkout\" |\n" +
  "| `reflect` | High-stakes or critical operations, ambiguous multi-cause alerts, tasks explicitly demanding verification before response. | \"Resolve critical incident inc-99 and confirm stability\", \"Investigate possible data corruption in database cluster and verify safety\" |\n\n" +
  "| `team` | Incident requests needing separate factual investigation, planning, and guarded incident execution. | \"Investigate the active incident, summarize evidence, and coordinate approved follow-up\" |\n\n" +
  "Output your choice as a structured object with route and reason.";

export interface ProductionGraphDependencies {
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  strategyRegistry?: ReadonlyMap<string, ReasoningStrategy>;
  learningReflector?: LearningReflector;
  onLearningError?: (category: string) => void;
  summarizer?: ConversationSummarizer;
  budgets?: SectionBudget;
  modelFactory?: () => ResilientChatModel;
  routeClassifier?: RouteClassifier;
  reflect?: (strategy: ReasoningStrategy) => ReasoningStrategy;
}

export interface ProductionGraph {
  invoke(input: ProductionGraphInput): Promise<ChatResponse>;
}

function defaultStrategyRegistry(): ReadonlyMap<string, ReasoningStrategy> {
  return new Map([
    ["react", reactStrategy],
    ["plan-and-execute", planAndExecuteStrategy],
    ["reflect", withReflection(reactStrategy)],
    ["team", teamStrategy],
  ]);
}

function scoreMemories(
  memories: Awaited<ReturnType<MemoryStore["recall"]>>,
): ScoredMemoryCandidate[] {
  return memories.map((memory, index) =>
    ScoredMemoryCandidateSchema.parse({
      fact: memory.fact,
      score: memories.length - index,
    }),
  );
}

export function createProductionGraph(
  dependencies: ProductionGraphDependencies,
): ProductionGraph {
  const strategyRegistry =
    dependencies.strategyRegistry ?? defaultStrategyRegistry();
  const summarizer =
    dependencies.summarizer ?? createConversationSummarizer();
  const budgets = dependencies.budgets ?? loadContextBudgets();
  const modelFactory = dependencies.modelFactory ?? createModel;

  const State = Annotation.Root({
    userId: Annotation<string>(),
    message: Annotation<string>(),
    conversationId: Annotation<string | null>(),
    approvalRequestContext: Annotation<ApprovalRequestContext | undefined>(),
    approvalContext: Annotation<ApprovalContext | null>({
      reducer: (_current, update) => update,
      default: () => null,
    }),
    strategyOverride: Annotation<ProductionGraphRoute | undefined>(),
    reflectOverride: Annotation<boolean>(),
    preparedContext: Annotation<z.infer<typeof ProductionContextSchema> | null>({
      reducer: (_current, update) => update,
      default: () => null,
    }),
    routing: Annotation<z.infer<typeof RoutingSchema> | null>({
      reducer: (_current, update) => update,
      default: () => null,
    }),
    strategyResult: Annotation<ReasoningResult | null>({
      reducer: (_current, update) => update,
      default: () => null,
    }),
    approvalRequested: Annotation<boolean>({
      reducer: (_current, update) => update,
      default: () => false,
    }),
    trace: Annotation<TraceEvent[]>({
      reducer: (current, update) => current.concat(update),
      default: () => [],
    }),
    chatResponse: Annotation<ChatResponse | null>({
      reducer: (_current, update) => update,
      default: () => null,
    }),
  });

  async function contextNode(state: typeof State.State) {
    const userId = MemoryUserIdSchema.parse(state.userId);
    const message = z.string().trim().min(1).parse(state.message);
    const isNewConversation = state.conversationId === null;
    const conversationId = isNewConversation
      ? dependencies.conversationStore.create()
      : ConversationIdSchema.parse(state.conversationId);
    const recentHistory = dependencies.conversationStore
      .lastMessages(conversationId, MAX_RECENT_HISTORY_MESSAGES)
      .map((item) => ConversationMessageSchema.parse(item));
    const savedSummary =
      dependencies.conversationStore.getSummary(conversationId);
    let summary: ConversationSummary | null = savedSummary
      ? ConversationSummarySchema.parse(savedSummary)
      : null;
    const recentIds = new Set(recentHistory.map(({ id }) => id));
    let pendingHistory = dependencies.conversationStore
      .messagesAfter(conversationId, summary?.coveredThroughMessageId)
      .map((item) => ConversationMessageSchema.parse(item))
      .filter(({ id }) => !recentIds.has(id));
    const trace: TraceEvent[] = [];
    let summaryMetrics: ContextMetrics | null = null;
    let summaryLlmCalls = 0;

    if (pendingHistory.length >= SUMMARY_REFRESH_THRESHOLD) {
      const summaryInput: ConversationSummaryInput = {
        previousSummary: summary?.summary ?? null,
        messages: pendingHistory,
      };
      const generated = ConversationSummaryResultSchema.parse(
        await withModelNode("context", () =>
          summarizer.summarize(summaryInput),
        ),
      );
      const coveredMessage = pendingHistory[pendingHistory.length - 1];
      if (!coveredMessage) {
        throw new Error("Cannot persist an empty conversation summary batch.");
      }

      summary = ConversationSummarySchema.parse({
        conversationId,
        summary: generated.summary,
        coveredThroughMessageId: coveredMessage.id,
        updatedAt: new Date().toISOString(),
      });
      dependencies.conversationStore.saveSummary(summary);
      pendingHistory = [];
      trace.push({
        node: "context",
        type: "summarize",
        messagesSummarized: summaryInput.messages.length,
        estimatedTokens: estimateTokens(generated.summary),
      });
      summaryMetrics = aggregateContextMetrics([
        {
          inputTokens: generated.inputTokens,
          sources: {
            currentMessage: "",
            conversationHistory: formatConversationSummaryInput(summaryInput),
            recalledMemories: "",
            agentInstructions: SUMMARIZER_PROMPT,
            operationalToolContext: "",
          },
        },
      ]);
      summaryLlmCalls = 1;
    }

    const history = [...pendingHistory, ...recentHistory];
    if (!isNewConversation && history.length === 0 && summary === null) {
      throw new UnknownConversationError(conversationId);
    }

    const memories = scoreMemories(
      await dependencies.memoryStore.recall(userId, message),
    );
    dependencies.conversationStore.append(conversationId, "user", message);
    const built = buildContext({
      agentInstructions: "",
      message,
      summary: summary?.summary ?? null,
      history,
      memories,
      budgets,
    });

    return {
      conversationId,
      approvalContext: state.approvalRequestContext
        ? ApprovalContextSchema.parse({
            ...state.approvalRequestContext,
            conversationId,
          })
        : null,
      preparedContext: ProductionContextSchema.parse({
        prompt: built.prompt,
        contextSources: built.contextSources,
        retainedHistory: built.retainedHistory,
        summaryMetrics,
        summaryLlmCalls,
      }),
      trace,
    };
  }

  async function routerNode(state: typeof State.State) {
    let routing: z.infer<typeof RoutingSchema>;
    if (state.strategyOverride || state.reflectOverride) {
      const route = state.reflectOverride
        ? "reflect"
        : state.strategyOverride;
      if (!route) throw new Error("A strategy override did not resolve to a route.");
      routing = {
        route,
        reason: state.reflectOverride
          ? "Manual operator override requested via reflect parameter."
          : "Manual operator override requested via strategy parameter.",
        override: true,
        llmCalls: 0,
      };
    } else {
      let decision: RouteDecision;
      try {
        decision = RouteDecisionSchema.parse(
          await withModelNode("router", () =>
            dependencies.routeClassifier
              ? dependencies.routeClassifier(state.message)
              : modelFactory()
                  .withStructuredOutput(RouteDecisionSchema)
                  .invoke([
                    ["system", ROUTER_SYSTEM_PROMPT],
                    ["user", state.message],
                  ]),
          ),
        );
      } catch (error) {
        if (
          error instanceof ModelUnavailableError ||
          error instanceof ModelConfigurationError ||
          error instanceof ModelInvocationError
        ) {
          throw error;
        }
        decision = {
          route: "react",
          reason: "Routing model failed; defaulted to the react strategy.",
        };
      }
      routing = { ...decision, override: false, llmCalls: 1 };
    }

    return {
      routing: RoutingSchema.parse(routing),
      trace: [
        {
          node: "router",
          type: "route" as const,
          route: routing.route,
          reason: routing.reason,
          override: routing.override,
        },
      ],
    };
  }

  async function runStrategy(
    state: typeof State.State,
    route: ProductionGraphRoute,
  ) {
    const context = ProductionContextSchema.parse(state.preparedContext);
    const routing = RoutingSchema.parse(state.routing);
    if (routing.route !== route) {
      throw new Error("Production graph entered a strategy node that does not match the route.");
    }
    const strategyName =
      route === "reflect" && state.reflectOverride && state.strategyOverride
        ? state.strategyOverride
        : route;
    const baseStrategy = strategyRegistry.get(strategyName);
    const strategy =
      route === "reflect" &&
      state.reflectOverride &&
      state.strategyOverride &&
      state.strategyOverride !== "reflect" &&
      baseStrategy &&
      dependencies.reflect
        ? dependencies.reflect(baseStrategy)
        : baseStrategy;
    if (!strategy) {
      throw new Error(`No reasoning strategy is configured for "${strategyName}".`);
    }

    let approvalRequested = false;
    const approvalContext = state.approvalContext
      ? ApprovalContextSchema.parse({
          ...state.approvalContext,
          recordIntent: async (
            proposal: Parameters<
              typeof state.approvalContext.recordIntent
            >[0],
          ) => {
            const outcome =
              await state.approvalContext!.recordIntent(proposal);
            if (outcome.kind === "pending") approvalRequested = true;
            return outcome;
          },
        })
      : undefined;
    const result = ReasoningResultSchema.parse(
      await withModelNode(route, () =>
        strategy.run({
          input: context.prompt,
          maxIterations: 8,
          userId: state.userId,
          contextSources: context.contextSources,
          ...(approvalContext
            ? { approvalContext }
            : {}),
        }),
      ),
    );
    const taggedTrace = result.trace.map((event) =>
      TraceEventSchema.parse({
        ...event,
        node:
          event.type === "handoff"
            ? event.node
            : route === "reflect" &&
          ["react", "plan-and-execute", "reflect"].includes(event.node)
            ? event.node
            : route,
      }),
    );
    return {
      strategyResult: { ...result, trace: taggedTrace },
      approvalRequested,
    };
  }

  const graph = new StateGraph(State)
    .addNode("context", contextNode)
    .addNode("router", routerNode)
    .addNode("react", (state) => runStrategy(state, "react"))
    .addNode("plan-and-execute", (state) =>
      runStrategy(state, "plan-and-execute"),
    )
    .addNode("reflect", (state) => runStrategy(state, "reflect"))
    .addNode("team", (state) => runStrategy(state, "team"))
    .addNode("response", async (state) => {
      const context = ProductionContextSchema.parse(state.preparedContext);
      const routing = RoutingSchema.parse(state.routing);
      const result = ReasoningResultSchema.parse(state.strategyResult);
      const conversationId = ConversationIdSchema.parse(state.conversationId);
      if (!state.approvalRequested) {
        dependencies.conversationStore.append(
          conversationId,
          "assistant",
          result.answer,
        );
      }
      const metrics = context.summaryMetrics
        ? combineContextMetrics([context.summaryMetrics, result.metrics])
        : result.metrics;
      const response = ChatResponseSchema.parse({
        ...result,
        conversationId,
        trace: [...state.trace, ...result.trace],
        metrics: {
          ...metrics,
          llmCalls:
            result.metrics.llmCalls +
            context.summaryLlmCalls +
            routing.llmCalls,
          latencyMs: result.metrics.latencyMs,
          historyMessages: context.retainedHistory.length,
          ...(result.metrics.modelUsed
            ? { modelUsed: result.metrics.modelUsed }
            : {}),
        },
      });

      if (dependencies.learningReflector) {
        void Promise.resolve()
          .then(() =>
            runWithIsolatedModelTelemetry(() =>
              dependencies.learningReflector!.learn(
                state.userId,
                state.message,
              ),
            ),
          )
          .catch((error: unknown) => {
            const category =
              error instanceof z.ZodError ? "ValidationError" : "LearningError";
            if (dependencies.onLearningError) {
              dependencies.onLearningError(category);
            } else {
              console.error("Background learning failed", category);
            }
          });
      }

      return { chatResponse: response };
    })
    .addEdge(START, "context")
    .addEdge("context", "router")
    .addConditionalEdges(
      "router",
      (state) => RoutingSchema.parse(state.routing).route,
      {
        react: "react",
        "plan-and-execute": "plan-and-execute",
        reflect: "reflect",
        team: "team",
      },
    )
    .addEdge("react", "response")
    .addEdge("plan-and-execute", "response")
    .addEdge("reflect", "response")
    .addEdge("team", "response")
    .addEdge("response", END)
    .compile();

  return {
    async invoke(rawInput) {
      const input = ProductionGraphInputSchema.parse(rawInput);
      const { result: state, telemetry } = await runWithModelTelemetry(() =>
        graph.invoke({
          userId: input.userId,
          message: input.message,
          conversationId: input.conversationId ?? null,
          approvalRequestContext: input.approvalRequestContext,
          approvalContext: null,
          strategyOverride: input.strategyOverride,
          reflectOverride: input.reflectOverride ?? false,
          preparedContext: null,
          routing: null,
          strategyResult: null,
          approvalRequested: false,
          trace: [],
          chatResponse: null,
        }),
      );
      const response = ChatResponseSchema.parse(state.chatResponse);
      return ChatResponseSchema.parse({
        ...response,
        trace: [...response.trace, ...telemetry.fallbackEvents],
      });
    },
  };
}
