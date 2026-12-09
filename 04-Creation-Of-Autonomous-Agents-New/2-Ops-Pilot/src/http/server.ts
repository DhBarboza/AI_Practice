import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import express from "express";
import type { ErrorRequestHandler, Express, Response } from "express";
import { z } from "zod";
import {
  createCorsMiddleware,
  parseCorsOrigins,
} from "./cors-config.js";
import { ModelUnavailableError } from "../agents/model.js";
import {
  createAgentRegistry,
  createProductionGraph,
} from "../agents/index.js";
import { withReflection } from "../agents/reflection.js";
import type {
  FallbackTraceEvent,
  ReasoningStrategy,
  TraceEvent,
} from "../agents/types.js";
import type { RouteClassifier } from "../agents/production-graph.js";
import { createLogger } from "../obs/logger.js";
import type { EventLogger } from "../obs/logger.js";
import { redactTraceEvent } from "../obs/trace-redaction.js";
import { ConversationIdSchema } from "../store/conversation-store.js";
import type { ConversationStore } from "../store/conversation-store.js";
import type { RequestCompletion, RequestStore } from "../store/request-store.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { SqliteMemoryStore } from "../store/sqlite-memory-store.js";
import { SqliteRequestStore } from "../store/sqlite-request-store.js";
import { MemoryUserIdSchema } from "../memory/memory-store.js";
import type { MemoryStore } from "../memory/memory-store.js";
import type { ApprovalStore } from "../store/approval-store.js";
import type { ApprovalIntentCreate } from "../store/approval-store.js";
import type { ApprovalIntentRecorder } from "../agents/types.js";
import { createLearningReflector } from "../memory/learning-reflector.js";
import type { LearningReflector } from "../memory/learning-reflector.js";
import type { ChatResponse } from "../services/chat-service.js";
import type { ConversationSummarizer } from "../services/conversation-summarizer.js";
import { UnknownConversationError } from "../services/chat-service.js";
import {
  ApprovalConflictError,
  ApprovalService,
  UnknownApprovalError,
} from "../services/approval-service.js";
import {
  aggregateRequestStats,
  RequestStatsQuerySchema,
  RequestStatsResponseSchema,
  resolveStatsWindow,
} from "../services/request-stats-service.js";

export const DEFAULT_CHAT_TIMEOUT_MS = 180_000;

const ChatRequestSchema = z
  .object({
    userId: MemoryUserIdSchema,
    message: z.string().trim().min(1),
    strategy: z.string().trim().min(1).optional(),
    reflect: z.boolean().optional(),
    conversationId: ConversationIdSchema.optional(),
  })
  .strict();
const StrategyOverrideSchema = z.enum([
  "react",
  "plan-and-execute",
  "reflect",
  "team",
]);
const ApprovalDecisionRequestSchema = z
  .object({ decision: z.enum(["approve", "deny"]) })
  .strict();

export interface ChatServerOptions {
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  requestStore: RequestStore;
  approvalStore: ApprovalStore;
  corsOrigins?: readonly string[];
  logger?: EventLogger;
  registry?: ReadonlyMap<string, ReasoningStrategy>;
  timeoutMs?: number;
  reflect?: (strategy: ReasoningStrategy) => ReasoningStrategy;
  learningReflector?: LearningReflector;
  onLearningError?: (category: string) => void;
  onLearningFallback?: (event: FallbackTraceEvent) => void;
  summarizer?: ConversationSummarizer;
  routeClassifier?: RouteClassifier;
}

class RequestTimeoutError extends Error {
  constructor() {
    super("Chat request timed out.");
    this.name = "RequestTimeoutError";
  }
}

interface ChatRequestContext {
  id: string;
  startedAt: string;
  userId: string | null;
  finalized: boolean;
}

interface RequestOutcome {
  status: RequestCompletion["status"];
  httpStatus: number;
  userId?: string | null;
  route?: RequestCompletion["route"];
  modelUsed?: string | null;
  promptTokens?: number | null;
  latencyMs?: number | null;
  metrics?: RequestCompletion["metrics"];
  failureCategory?: string | null;
  trace?: readonly TraceEvent[];
}

function runWithTimeout<T>(run: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new RequestTimeoutError()), timeoutMs);
  });

  return Promise.race([run, deadline]).finally(() => clearTimeout(timeout));
}

function malformedJsonIssues(): z.ZodIssue[] {
  return [
    {
      code: "custom",
      path: [],
      message: "Malformed JSON request body.",
    },
  ];
}

function isJsonParserError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    error.type === "entity.parse.failed"
  );
}

function getSelectedRoute(
  trace: readonly TraceEvent[],
): RequestCompletion["route"] {
  const routeEvent = trace.find((event) => event.type === "route");
  return routeEvent?.type === "route" ? routeEvent.route : null;
}

export function createApp(options: ChatServerOptions): Express {
  const registry =
    options.registry ?? createAgentRegistry(undefined, options.memoryStore);
  const strategyRegistry = new Map(registry);
  const reactStrategy = strategyRegistry.get("react");
  if (!strategyRegistry.has("reflect") && reactStrategy) {
    strategyRegistry.set("reflect", (options.reflect ?? withReflection)(reactStrategy));
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
  const approvalService = new ApprovalService(options.approvalStore);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("timeoutMs must be a positive finite number.");
  }
  const reflect = options.reflect ?? withReflection;
  const graph = createProductionGraph({
    conversationStore: options.conversationStore,
    memoryStore: options.memoryStore,
    strategyRegistry,
    reflect,
    learningReflector:
      options.learningReflector ??
      createLearningReflector({
        memoryStore: options.memoryStore,
        ...(options.onLearningFallback
          ? { onFallback: options.onLearningFallback }
          : {}),
      }),
    ...(options.onLearningError
      ? { onLearningError: options.onLearningError }
      : {}),
    ...(options.summarizer ? { summarizer: options.summarizer } : {}),
    ...(options.routeClassifier
      ? { routeClassifier: options.routeClassifier }
      : {}),
  });
  const app = express();
  const logger = options.logger ?? createLogger();
  const contexts = new WeakMap<Response, ChatRequestContext>();

  app.use(
    createCorsMiddleware(
      options.corsOrigins ?? parseCorsOrigins(process.env.OPSPILOT_CORS_ORIGINS),
    ),
  );

  function finishRequest(
    context: ChatRequestContext,
    outcome: RequestOutcome,
  ): void {
    if (context.finalized) {
      throw new Error("Chat request has already been finalized.");
    }

    const trace = outcome.trace ?? [];
    const route = outcome.route ?? getSelectedRoute(trace);
    if (outcome.status === "ok" && route === null) {
      throw new Error("Successful chat response is missing its selected route.");
    }
    const completion: RequestCompletion = {
      id: context.id,
      userId: outcome.userId ?? context.userId,
      route,
      modelUsed: outcome.modelUsed ?? null,
      promptTokens: outcome.promptTokens ?? null,
      latencyMs: outcome.latencyMs ?? null,
      status: outcome.status,
      completedAt: new Date().toISOString(),
      httpStatus: outcome.httpStatus,
      metrics: outcome.metrics ?? null,
      failureCategory: outcome.failureCategory ?? null,
    };

    options.requestStore.finish(completion, trace);
    context.finalized = true;

    for (const event of trace) {
      logger.info({
        requestId: context.id,
        node: event.node,
        type: event.type,
        ...(event.type === "route" ? { route: event.route } : {}),
      });
    }

    if (outcome.status === "ok") {
      if (route === null) {
        throw new Error("Successful chat response is missing its selected route.");
      }
      logger.info({
        requestId: context.id,
        node: "resposta",
        type: "done",
        route,
        tokens: completion.promptTokens,
      });
      return;
    }

    const metadata = {
      requestId: context.id,
      node: "http",
      type: outcome.status === "timeout" ? "timeout" : "failed",
      httpStatus: outcome.httpStatus,
      durationMs: Math.max(0, Date.now() - Date.parse(context.startedAt)),
      ...(completion.failureCategory
        ? { errorCategory: completion.failureCategory }
        : {}),
    };
    if (outcome.status === "timeout") {
      logger.warn(metadata);
    } else {
      logger.error(metadata);
    }
  }

  app.use((request, response, next) => {
    const path = request.path.toLowerCase().replace(/\/+$/, "");
    if (request.method !== "POST" || path !== "/chat") {
      next();
      return;
    }

    const context: ChatRequestContext = {
      id: `req-${randomUUID()}`,
      startedAt: new Date().toISOString(),
      userId: null,
      finalized: false,
    };
    contexts.set(response, context);
    response.setHeader("X-Request-Id", context.id);
    options.requestStore.start({ id: context.id, startedAt: context.startedAt });
    logger.info({ requestId: context.id, node: "http", type: "started" });
    next();
  });
  app.use(express.json());
  app.post("/chat", async (request, response) => {
    const context = contexts.get(response);
    if (!context) {
      response.status(500).json({ error: "Internal server error" });
      return;
    }

    const parsedRequest = ChatRequestSchema.safeParse(request.body);
    if (!parsedRequest.success) {
      finishRequest(context, {
        status: "error",
        httpStatus: 400,
        failureCategory: "invalid_request",
      });
      response.status(400).json({
        requestId: context.id,
        issues: parsedRequest.error.issues,
      });
      return;
    }

    const {
      message,
      userId,
      strategy: strategyName,
      reflect: shouldReflect = false,
      conversationId,
    } = parsedRequest.data;
    context.userId = userId;
    const strategyOverride =
      strategyName === undefined
        ? undefined
        : StrategyOverrideSchema.safeParse(strategyName);
    if (strategyOverride && !strategyOverride.success) {
      finishRequest(context, {
        status: "error",
        httpStatus: 422,
        failureCategory: "unknown_strategy",
      });
      response
        .status(422)
        .json({ requestId: context.id, error: "Unknown strategy" });
      return;
    }

    let result: ChatResponse;
    let pendingApproval: { approvalId: string; summary: string } | null = null;
    let stagedApproval: ApprovalIntentCreate | null = null;
    const recordApprovalIntent: ApprovalIntentRecorder = async (proposal) => {
      if (stagedApproval) {
        return { kind: "blocked", summary: stagedApproval.summary };
      }
      stagedApproval = approvalService.prepareIntent(proposal);
      return { kind: "pending", summary: stagedApproval.summary };
    };
    try {
      result = await runWithTimeout(
        graph.invoke({
          userId,
          message,
          conversationId,
          ...(strategyOverride?.success
            ? { strategyOverride: strategyOverride.data }
            : {}),
          reflectOverride: shouldReflect,
          approvalRequestContext: {
            requestId: context.id,
            recordIntent: recordApprovalIntent,
          },
        }),
        timeoutMs,
      );
      if (stagedApproval) {
        const approval = approvalService.persistIntent(stagedApproval);
        pendingApproval = {
          approvalId: approval.approvalId,
          summary: approval.summary,
        };
      }
    } catch (error) {
      if (error instanceof ModelUnavailableError) {
        const trace = error.trace.map(redactTraceEvent);
        finishRequest(context, {
          status: "error",
          httpStatus: 503,
          failureCategory: "models_unavailable",
          trace,
        });
        response.status(503).json({
          requestId: context.id,
          error: "Models unavailable",
          trace,
        });
        return;
      }
      if (error instanceof RequestTimeoutError) {
        finishRequest(context, {
          status: "timeout",
          httpStatus: 504,
          failureCategory: "request_timeout",
        });
        response
          .status(504)
          .json({ requestId: context.id, error: "Request timed out" });
        return;
      }
      if (error instanceof UnknownConversationError) {
        finishRequest(context, {
          status: "error",
          httpStatus: 404,
          failureCategory: "unknown_conversation",
        });
        response
          .status(404)
          .json({ requestId: context.id, error: "Unknown conversation" });
        return;
      }
      finishRequest(context, {
        status: "error",
        httpStatus: 500,
        failureCategory: "internal_error",
      });
      response
        .status(500)
        .json({ requestId: context.id, error: "Internal server error" });
      return;
    }

    const trace = result.trace.map(redactTraceEvent);
    finishRequest(context, {
      status: pendingApproval ? "pending_approval" : "ok",
      httpStatus: pendingApproval ? 202 : 200,
      userId,
      route: getSelectedRoute(result.trace),
      modelUsed: result.metrics.modelUsed,
      promptTokens: result.metrics.promptTokens,
      latencyMs: result.metrics.latencyMs,
      metrics: result.metrics,
      trace,
    });
    if (pendingApproval) {
      response.status(202).json({
        requestId: context.id,
        conversationId: result.conversationId,
        approval: pendingApproval,
        trace,
        metrics: result.metrics,
      });
      return;
    }
    response.status(200).json({ ...result, requestId: context.id, trace });
  });

  app.post("/approvals/:approvalId", (request, response) => {
    const approvalId = z.string().trim().min(1).safeParse(request.params.approvalId);
    if (!approvalId.success) {
      response.status(404).json({ error: "Approval not found" });
      return;
    }
    const decision = ApprovalDecisionRequestSchema.safeParse(request.body);
    if (!decision.success) {
      response.status(400).json({ error: "Invalid approval decision" });
      return;
    }

    try {
      response
        .status(200)
        .json(approvalService.decide(approvalId.data, decision.data));
    } catch (error) {
      if (error instanceof UnknownApprovalError) {
        response.status(404).json({ error: "Approval not found" });
        return;
      }
      if (error instanceof ApprovalConflictError) {
        response.status(409).json({ error: "Approval already decided" });
        return;
      }
      response.status(500).json({ error: "Internal server error" });
    }
  });

  app.get("/requests/:id", (request, response) => {
    const requestId = z.string().trim().min(1).safeParse(request.params.id);
    if (!requestId.success) {
      response.status(404).json({ error: "Request not found" });
      return;
    }
    const storedRequest = options.requestStore.get(requestId.data);
    if (!storedRequest) {
      response.status(404).json({ error: "Request not found" });
      return;
    }

    const { id, ...record } = storedRequest;
    response.status(200).json({ requestId: id, ...record });
  });

  app.get("/stats", (request, response) => {
    const query = RequestStatsQuerySchema.safeParse(request.query);
    if (!query.success) {
      response.status(400).json({ error: "Invalid statistics query" });
      return;
    }

    const window = resolveStatsWindow(query.data);
    const records = options.requestStore.listStartedBetween(
      window.from,
      window.to,
    );
    const stats = RequestStatsResponseSchema.parse(
      aggregateRequestStats(records, window),
    );
    response.status(200).json(stats);
  });

  const jsonErrorHandler: ErrorRequestHandler = (
    error,
    _request,
    response,
    next,
  ) => {
    if (isJsonParserError(error)) {
      const context = contexts.get(response);
      if (context) {
        finishRequest(context, {
          status: "error",
          httpStatus: 400,
          failureCategory: "malformed_json",
        });
        response.status(400).json({
          requestId: context.id,
          issues: malformedJsonIssues(),
        });
        return;
      }
      response.status(400).json({ issues: malformedJsonIssues() });
      return;
    }
    next(error);
  };
  app.use(jsonErrorHandler);
  const genericErrorHandler: ErrorRequestHandler = (
    _error,
    _request,
    response,
    _next,
  ) => {
    const context = contexts.get(response);
    response.status(500).json({
      ...(context ? { requestId: context.id } : {}),
      error: "Internal server error",
    });
  };
  app.use(genericErrorHandler);

  return app;
}

async function main(): Promise<void> {
  const rawPort = process.env.PORT ?? "3000";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const store = new SqliteOpsStore();
  const conversationStore = new SqliteConversationStore();
  const requestStore = new SqliteRequestStore();
  let memoryStore: SqliteMemoryStore;
  try {
    memoryStore = new SqliteMemoryStore();
  } catch (error) {
    store.close();
    conversationStore.close();
    requestStore.close();
    throw error;
  }
  const server = createServer(
    createApp({
      registry: createAgentRegistry(store, memoryStore),
      approvalStore: store,
      conversationStore,
      memoryStore,
      requestStore,
    }),
  );
  server.once("close", () => {
    store.close();
    conversationStore.close();
    memoryStore.close();
    requestStore.close();
  });
  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(port, () => {
        server.off("error", rejectListen);
        console.log(`OpsPilot HTTP server listening on port ${port}`);
        resolveListen();
      });
    });
  } catch (error) {
    store.close();
    conversationStore.close();
    memoryStore.close();
    requestStore.close();
    throw error;
  }

  const shutdown = () => {
    server.close((error) => {
      if (error) {
        console.error(error.message);
        process.exitCode = 1;
      }
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
