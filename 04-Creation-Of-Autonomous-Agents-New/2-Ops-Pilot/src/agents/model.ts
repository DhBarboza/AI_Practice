import { AsyncLocalStorage } from "node:async_hooks";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { BaseMessage } from "@langchain/core/messages";
import type { AIMessageChunk } from "@langchain/core/messages";
import type { ChatGeneration, ChatResult } from "@langchain/core/outputs";
import { RunnableLambda } from "@langchain/core/runnables";
import type { Runnable } from "@langchain/core/runnables";
import { ChatOpenAI } from "@langchain/openai";
import type { BaseChatOpenAICallOptions } from "@langchain/openai";
import { z } from "zod";
import { FallbackTraceEventSchema } from "./types.js";
import type { FallbackTraceEvent } from "./types.js";

export const openRouterBaseUrl = "https://openrouter.ai/api/v1";

export interface OpenRouterModelConfig {
  apiKey: string;
  model: string;
  temperature: 0;
  modelKwargs: { provider: { sort: "latency" } };
  configuration: { baseURL: string };
}

export interface OpenRouterEnvironment {
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  OPENROUTER_MODEL_FALLBACK?: string;
}

export interface OpenRouterModelPairConfig {
  primary: OpenRouterModelConfig;
  fallback?: OpenRouterModelConfig;
}

const OpenRouterEnvironmentSchema = z.object({
  OPENROUTER_API_KEY: z.string().trim().min(1),
  OPENROUTER_MODEL: z.string().trim().min(1),
  OPENROUTER_MODEL_FALLBACK: z.string().trim().min(1).optional(),
});

interface MutableModelTelemetry {
  fallbackEvents: FallbackTraceEvent[];
  modelUsed?: string;
  modelUseCount: number;
}

export interface ModelTelemetrySnapshot {
  fallbackEvents: FallbackTraceEvent[];
  modelUsed?: string;
}

const modelTelemetryStorage = new AsyncLocalStorage<MutableModelTelemetry>();
const modelNodeStorage = new AsyncLocalStorage<string>();

function snapshotTelemetry(
  telemetry: MutableModelTelemetry,
): ModelTelemetrySnapshot {
  return {
    fallbackEvents: [...telemetry.fallbackEvents],
    ...(telemetry.modelUsed ? { modelUsed: telemetry.modelUsed } : {}),
  };
}

export async function runWithModelTelemetry<T>(
  operation: () => Promise<T>,
): Promise<{ result: T; telemetry: ModelTelemetrySnapshot }> {
  const existing = modelTelemetryStorage.getStore();
  if (existing) {
    return {
      result: await operation(),
      telemetry: snapshotTelemetry(existing),
    };
  }

  const telemetry: MutableModelTelemetry = {
    fallbackEvents: [],
    modelUseCount: 0,
  };
  let result: T;
  try {
    result = await modelTelemetryStorage.run(telemetry, operation);
  } catch (error) {
    if (error instanceof ModelUnavailableError) {
      throw new ModelUnavailableError(
        telemetry.fallbackEvents.length
          ? telemetry.fallbackEvents
          : error.trace,
      );
    }
    throw error;
  }
  return { result, telemetry: snapshotTelemetry(telemetry) };
}

export async function runWithIsolatedModelTelemetry<T>(
  operation: () => Promise<T>,
): Promise<T> {
  const telemetry: MutableModelTelemetry = {
    fallbackEvents: [],
    modelUseCount: 0,
  };
  try {
    return await modelTelemetryStorage.run(telemetry, operation);
  } catch (error) {
    if (error instanceof ModelUnavailableError) {
      throw new ModelUnavailableError(
        telemetry.fallbackEvents.length
          ? telemetry.fallbackEvents
          : error.trace,
      );
    }
    throw error;
  }
}

export function getModelTelemetry(): ModelTelemetrySnapshot | undefined {
  const telemetry = modelTelemetryStorage.getStore();
  return telemetry ? snapshotTelemetry(telemetry) : undefined;
}

export function getCurrentModelUsed(): string | undefined {
  return modelTelemetryStorage.getStore()?.modelUsed;
}

export function getModelUsageCheckpoint(): number {
  return modelTelemetryStorage.getStore()?.modelUseCount ?? 0;
}

export function getModelUsedSince(checkpoint: number): string | undefined {
  const telemetry = modelTelemetryStorage.getStore();
  return telemetry && telemetry.modelUseCount > checkpoint
    ? telemetry.modelUsed
    : undefined;
}

export async function withModelNode<T>(
  node: string,
  operation: () => Promise<T>,
): Promise<T> {
  return modelNodeStorage.run(node, operation);
}

function recordModelUsed(model: string): void {
  const telemetry = modelTelemetryStorage.getStore();
  if (telemetry) {
    telemetry.modelUsed = model;
    telemetry.modelUseCount += 1;
  }
}

function createFallbackEvent(
  primaryModel: string,
  fallbackModel: string,
): FallbackTraceEvent {
  return FallbackTraceEventSchema.parse({
    node: modelNodeStorage.getStore() ?? "model",
    type: "fallback",
    primaryModel,
    fallbackModel,
    failureCategory: "primary_exhausted",
  });
}

function recordFallbackEvent(event: FallbackTraceEvent): void {
  modelTelemetryStorage.getStore()?.fallbackEvents.push(event);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

const TRANSIENT_NETWORK_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);

export function isTransientModelError(error: unknown): boolean {
  const record = asRecord(error);
  if (!record) return false;

  const status = record.status ?? record.statusCode;
  if (
    typeof status === "number" &&
    (status === 408 || status === 425 || status === 429 || status >= 500)
  ) {
    return true;
  }

  const code = record.code;
  if (typeof code === "string" && TRANSIENT_NETWORK_CODES.has(code)) {
    return true;
  }

  const cause = record.cause;
  return cause !== error && cause !== undefined
    ? isTransientModelError(cause)
    : false;
}

export class ModelConfigurationError extends Error {
  constructor(variable: string) {
    super(`${variable} is required or invalid.`);
    this.name = "ModelConfigurationError";
  }
}

export class ModelInvocationError extends Error {
  constructor() {
    super("A model request could not be completed.");
    this.name = "ModelInvocationError";
  }
}

export class ModelUnavailableError extends Error {
  readonly trace: FallbackTraceEvent[];

  constructor(trace: readonly FallbackTraceEvent[]) {
    super("All configured models are unavailable.");
    this.name = "ModelUnavailableError";
    this.trace = trace.map((event) => FallbackTraceEventSchema.parse(event));
  }
}

export interface ResilientRunnableOptions {
  primaryModel: string;
  fallbackModel?: string;
}

export function createResilientRunnable<Input, Output>(
  primary: Runnable<Input, Output>,
  fallback: Runnable<Input, Output> | undefined,
  options: ResilientRunnableOptions,
): Runnable<Input, Output> {
  if (fallback && !options.fallbackModel) {
    throw new ModelConfigurationError("OPENROUTER_MODEL_FALLBACK");
  }

  return RunnableLambda.from(async (input: Input, config) => {
    let primaryError: unknown;
    let fallbackError: unknown;
    let fallbackActivated = false;
    const fallbackEvents: FallbackTraceEvent[] = [];

    const trackedPrimary = RunnableLambda.from(async (value: Input, callConfig) => {
      try {
        const output = await primary.invoke(value, callConfig);
        recordModelUsed(options.primaryModel);
        return output;
      } catch (error) {
        primaryError = error;
        throw error;
      }
    }).withRetry({
      stopAfterAttempt: 3,
      onFailedAttempt(error) {
        if (!isTransientModelError(error)) throw error;
      },
    });

    const fallbackRunnable = fallback
      ? RunnableLambda.from(async (value: Input, callConfig) => {
          if (!isTransientModelError(primaryError)) {
            throw primaryError ?? new Error("Primary model failed.");
          }
          fallbackActivated = true;
          const event = createFallbackEvent(
            options.primaryModel,
            options.fallbackModel!,
          );
          fallbackEvents.push(event);
          recordFallbackEvent(event);
          try {
            const output = await fallback.invoke(value, callConfig);
            recordModelUsed(options.fallbackModel!);
            return output;
          } catch (error) {
            fallbackError = error;
            throw error;
          }
        })
      : undefined;

    try {
      return await trackedPrimary
        .withFallbacks(fallbackRunnable ? [fallbackRunnable] : [])
        .invoke(input, config);
    } catch (error) {
      const allBranchesUnavailable =
        isTransientModelError(primaryError) &&
        (!fallback ||
          (fallbackActivated && isTransientModelError(fallbackError)));
      if (allBranchesUnavailable) {
        throw new ModelUnavailableError(fallbackEvents);
      }
      if (fallbackError !== undefined || primaryError !== undefined) {
        throw new ModelInvocationError();
      }
      throw error;
    }
  });
}

export function getOpenRouterModelPairConfig(
  env: OpenRouterEnvironment,
): OpenRouterModelPairConfig {
  const parsed = OpenRouterEnvironmentSchema.safeParse(env);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw new ModelConfigurationError(
      String(field ?? "OpenRouter configuration"),
    );
  }

  const primary: OpenRouterModelConfig = {
    apiKey: parsed.data.OPENROUTER_API_KEY,
    model: parsed.data.OPENROUTER_MODEL,
    temperature: 0 as const,
    modelKwargs: { provider: { sort: "latency" } },
    configuration: { baseURL: openRouterBaseUrl },
  };
  const fallbackModel = parsed.data.OPENROUTER_MODEL_FALLBACK;
  return {
    primary,
    ...(fallbackModel
      ? { fallback: { ...primary, model: fallbackModel } }
      : {}),
  };
}

export function getOpenRouterModelConfig(
  env: OpenRouterEnvironment,
): OpenRouterModelConfig {
  return getOpenRouterModelPairConfig(env).primary;
}

export class ResilientChatModel extends BaseChatModel<
  BaseChatOpenAICallOptions,
  AIMessageChunk
> {
  constructor(
    private readonly primary: ChatOpenAI,
    private readonly fallback: ChatOpenAI | undefined,
    private readonly primaryModel: string,
    private readonly fallbackModel: string | undefined,
  ) {
    super({});
  }

  override _llmType(): string {
    return "openrouter_resilient_chat_model";
  }

  override bindTools(
    tools: Parameters<ChatOpenAI["bindTools"]>[0],
    kwargs?: Parameters<ChatOpenAI["bindTools"]>[1],
  ): ReturnType<ChatOpenAI["bindTools"]> {
    const primary = this.primary.bindTools(tools, kwargs);
    const fallback = this.fallback?.bindTools(tools, kwargs);
    return createResilientRunnable(primary, fallback, {
      primaryModel: this.primaryModel,
      fallbackModel: this.fallbackModel,
    });
  }

  override async _generate(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
  ): Promise<ChatResult> {
    const createBranch = (model: ChatOpenAI) =>
      RunnableLambda.from(async (input: BaseMessage[], config) => {
        const result = await model.generate(
          [input],
          options,
          config.callbacks,
        );
        const generation = result.generations[0]?.[0];
        if (
          !generation ||
          !("message" in generation) ||
          !(generation.message instanceof BaseMessage)
        ) {
          throw new Error("Chat model returned no chat generation.");
        }
        const chatGeneration: ChatGeneration = {
          text: generation.text,
          message: generation.message,
          ...(generation.generationInfo
            ? { generationInfo: generation.generationInfo }
            : {}),
        };
        return {
          generations: [chatGeneration],
          llmOutput: result.llmOutput,
        } satisfies ChatResult;
      });

    return createResilientRunnable(
      createBranch(this.primary),
      this.fallback ? createBranch(this.fallback) : undefined,
      {
        primaryModel: this.primaryModel,
        fallbackModel: this.fallbackModel,
      },
    ).invoke(messages);
  }
}

export function createModel(): ResilientChatModel {
  const { primary: primaryConfig, fallback: fallbackConfig } =
    getOpenRouterModelPairConfig(process.env);
  return new ResilientChatModel(
    new ChatOpenAI(primaryConfig),
    fallbackConfig ? new ChatOpenAI(fallbackConfig) : undefined,
    primaryConfig.model,
    fallbackConfig?.model,
  );
}
