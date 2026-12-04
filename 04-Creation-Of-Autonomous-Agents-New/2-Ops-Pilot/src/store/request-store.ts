import { z } from "zod";
import {
  RouteDecisionSchema,
  TraceEventSchema,
} from "../agents/types.js";
import type { TraceEvent } from "../agents/types.js";
import { ChatResponseSchema } from "../services/chat-service.js";

export const RequestStatusSchema = z.enum([
  "in_progress",
  "ok",
  "pending_approval",
  "error",
  "timeout",
]);

export const RequestStartSchema = z
  .object({
    id: z.string().trim().min(1),
    startedAt: z.string().datetime(),
  })
  .strict();

export const RequestStatsRecordSchema = z
  .object({
    startedAt: z.string().datetime(),
    route: RouteDecisionSchema.shape.route.nullable(),
    modelUsed: z.string().trim().min(1).nullable(),
    status: RequestStatusSchema,
    promptTokens: z.number().int().nonnegative().nullable(),
    latencyMs: z.number().nonnegative().nullable(),
  })
  .strict();

export const RequestRecordSchema = z
  .object({
    id: z.string().trim().min(1),
    userId: z.string().trim().min(1).nullable(),
    route: RouteDecisionSchema.shape.route.nullable(),
    modelUsed: z.string().trim().min(1).nullable(),
    promptTokens: z.number().int().nonnegative().nullable(),
    latencyMs: z.number().nonnegative().nullable(),
    status: RequestStatusSchema,
    startedAt: z.string().datetime(),
    completedAt: z.string().datetime().nullable(),
    httpStatus: z.number().int().min(100).max(599).nullable(),
    metrics: ChatResponseSchema.shape.metrics.nullable(),
    failureCategory: z.string().trim().min(1).nullable(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.status === "in_progress") {
      if (request.completedAt !== null || request.httpStatus !== null) {
        context.addIssue({
          code: "custom",
          path: ["status"],
          message: "In-progress requests cannot have a completion outcome.",
        });
      }
      if (request.metrics !== null) {
        context.addIssue({
          code: "custom",
          path: ["metrics"],
          message: "In-progress requests cannot have metrics.",
        });
      }
      return;
    }

    if (request.completedAt === null || request.httpStatus === null) {
      context.addIssue({
        code: "custom",
        path: ["completedAt"],
        message: "Finalized requests require completion time and HTTP status.",
      });
    }
    if (
      (request.status === "ok" || request.status === "pending_approval") &&
      request.metrics === null
    ) {
      context.addIssue({
        code: "custom",
        path: ["metrics"],
        message: "Accepted requests must include metrics.",
      });
    }
    if (
      request.status === "ok" &&
      request.httpStatus !== null &&
      request.httpStatus !== 200
    ) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Successful requests must use HTTP status 200.",
      });
    }
    if (
      request.status === "timeout" &&
      request.httpStatus !== null &&
      request.httpStatus !== 504
    ) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Timed-out requests must use HTTP status 504.",
      });
    }
    if (
      request.status === "pending_approval" &&
      request.httpStatus !== null &&
      request.httpStatus !== 202
    ) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Pending approval requests must use HTTP status 202.",
      });
    }
    if (
      request.status === "error" &&
      request.httpStatus === 200
    ) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Failed requests cannot use HTTP status 200.",
      });
    }
    if (
      (request.status === "ok" || request.status === "pending_approval") &&
      request.metrics !== null &&
      (request.userId === null ||
        request.route === null ||
        request.modelUsed === null ||
        request.promptTokens !== request.metrics.promptTokens ||
        request.latencyMs !== request.metrics.latencyMs ||
        request.modelUsed !== request.metrics.modelUsed)
    ) {
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "Successful request fields must match its chat metrics.",
      });
    }
  });

export const RequestCompletionSchema = z
  .object({
    id: z.string().trim().min(1),
    userId: z.string().trim().min(1).nullable(),
    route: RouteDecisionSchema.shape.route.nullable(),
    modelUsed: z.string().trim().min(1).nullable(),
    promptTokens: z.number().int().nonnegative().nullable(),
    latencyMs: z.number().nonnegative().nullable(),
    status: z.enum(["ok", "pending_approval", "error", "timeout"]),
    completedAt: z.string().datetime(),
    httpStatus: z.number().int().min(100).max(599),
    metrics: ChatResponseSchema.shape.metrics.nullable(),
    failureCategory: z.string().trim().min(1).nullable(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.status === "ok" && request.httpStatus !== 200) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Successful requests must use HTTP status 200.",
      });
    }
    if (
      (request.status === "ok" || request.status === "pending_approval") &&
      request.metrics === null
    ) {
      context.addIssue({
        code: "custom",
        path: ["metrics"],
        message: "Accepted requests must include metrics.",
      });
    }
    if (
      request.status === "timeout" &&
      request.httpStatus !== 504
    ) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Timed-out requests must use HTTP status 504.",
      });
    }
    if (
      request.status === "pending_approval" &&
      request.httpStatus !== 202
    ) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Pending approval requests must use HTTP status 202.",
      });
    }
    if (request.status === "error" && request.httpStatus === 200) {
      context.addIssue({
        code: "custom",
        path: ["httpStatus"],
        message: "Failed requests cannot use HTTP status 200.",
      });
    }
    if (
      (request.status === "ok" || request.status === "pending_approval") &&
      (request.userId === null ||
        request.route === null ||
        request.modelUsed === null ||
        request.promptTokens !== request.metrics?.promptTokens ||
        request.latencyMs !== request.metrics?.latencyMs ||
        request.modelUsed !== request.metrics?.modelUsed)
    ) {
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "Successful request fields must match its chat metrics.",
      });
    }
  });

export const TraceEventRecordSchema = z
  .object({
    requestId: z.string().trim().min(1),
    seq: z.number().int().nonnegative(),
    occurredAt: z.string().datetime(),
    node: z.string().trim().min(1),
    type: z.string().trim().min(1),
    payload: TraceEventSchema,
  })
  .strict()
  .superRefine((event, context) => {
    if (event.payload.node !== event.node) {
      context.addIssue({
        code: "custom",
        path: ["node"],
        message: "Trace node must match its payload.",
      });
    }
    if (event.payload.type !== event.type) {
      context.addIssue({
        code: "custom",
        path: ["type"],
        message: "Trace type must match its payload.",
      });
    }
  });

export const RequestWithTraceSchema = RequestRecordSchema.extend({
  trace: z.array(TraceEventSchema),
}).strict();

export type RequestStart = z.infer<typeof RequestStartSchema>;
export type RequestStatsRecord = z.infer<typeof RequestStatsRecordSchema>;
export type RequestRecord = z.infer<typeof RequestRecordSchema>;
export type RequestCompletion = z.infer<typeof RequestCompletionSchema>;
export type TraceEventRecord = z.infer<typeof TraceEventRecordSchema>;
export type RequestWithTrace = z.infer<typeof RequestWithTraceSchema>;

export interface RequestStore {
  start(request: RequestStart): void;
  finish(request: RequestCompletion, trace: readonly TraceEvent[]): void;
  get(id: string): RequestWithTrace | null;
  listStartedBetween(from: string, to: string): RequestStatsRecord[];
  close(): void;
}

export type { TraceEvent };
