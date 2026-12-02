import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import express from "express";
import type { ErrorRequestHandler, Express } from "express";
import { z } from "zod";
import { ModelUnavailableError } from "../agents/model.js";
import {
  createAgentRegistry,
  createProductionGraph,
} from "../agents/index.js";
import { withReflection } from "../agents/reflection.js";
import type { FallbackTraceEvent, ReasoningStrategy } from "../agents/types.js";
import type { RouteClassifier } from "../agents/production-graph.js";
import { ConversationIdSchema } from "../store/conversation-store.js";
import type { ConversationStore } from "../store/conversation-store.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { SqliteMemoryStore } from "../store/sqlite-memory-store.js";
import { MemoryUserIdSchema } from "../memory/memory-store.js";
import type { MemoryStore } from "../memory/memory-store.js";
import { createLearningReflector } from "../memory/learning-reflector.js";
import type { LearningReflector } from "../memory/learning-reflector.js";
import type { ConversationSummarizer } from "../services/conversation-summarizer.js";
import { UnknownConversationError } from "../services/chat-service.js";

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
]);

export interface ChatServerOptions {
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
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

export function createApp(options: ChatServerOptions): Express {
  const registry =
    options.registry ?? createAgentRegistry(undefined, options.memoryStore);
  const strategyRegistry = new Map(registry);
  const reactStrategy = strategyRegistry.get("react");
  if (!strategyRegistry.has("reflect") && reactStrategy) {
    strategyRegistry.set("reflect", (options.reflect ?? withReflection)(reactStrategy));
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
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

  app.use(express.json());
  app.post("/chat", async (request, response) => {
    const parsedRequest = ChatRequestSchema.safeParse(request.body);
    if (!parsedRequest.success) {
      response.status(400).json({ issues: parsedRequest.error.issues });
      return;
    }

    const {
      message,
      userId,
      strategy: strategyName,
      reflect: shouldReflect = false,
      conversationId,
    } = parsedRequest.data;
    const strategyOverride =
      strategyName === undefined
        ? undefined
        : StrategyOverrideSchema.safeParse(strategyName);
    if (strategyOverride && !strategyOverride.success) {
      response.status(422).json({ error: "Unknown strategy" });
      return;
    }

    try {
      const result = await runWithTimeout(
        graph.invoke({
          userId,
          message,
          conversationId,
          ...(strategyOverride?.success
            ? { strategyOverride: strategyOverride.data }
            : {}),
          reflectOverride: shouldReflect,
        }),
        timeoutMs,
      );
      response.status(200).json(result);
    } catch (error) {
      if (error instanceof ModelUnavailableError) {
        response.status(503).json({
          error: "Models unavailable",
          trace: error.trace,
        });
        return;
      }
      if (error instanceof RequestTimeoutError) {
        response.status(504).json({ error: "Request timed out" });
        return;
      }
      if (error instanceof UnknownConversationError) {
        response.status(404).json({ error: "Unknown conversation" });
        return;
      }
      response.status(500).json({ error: "Internal server error" });
    }
  });

  const jsonErrorHandler: ErrorRequestHandler = (error, _request, response, next) => {
    if (isJsonParserError(error)) {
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
    response.status(500).json({ error: "Internal server error" });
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
  let memoryStore: SqliteMemoryStore;
  try {
    memoryStore = new SqliteMemoryStore();
  } catch (error) {
    store.close();
    conversationStore.close();
    throw error;
  }
  const server = createServer(
    createApp({
      registry: createAgentRegistry(store, memoryStore),
      conversationStore,
      memoryStore,
    }),
  );
  server.once("close", () => {
    store.close();
    conversationStore.close();
    memoryStore.close();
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
