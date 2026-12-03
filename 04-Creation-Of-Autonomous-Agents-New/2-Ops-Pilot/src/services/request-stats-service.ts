import { z } from "zod";
import { RequestStatsRecordSchema } from "../store/request-store.js";
import type { RequestStatsRecord } from "../store/request-store.js";

const MAX_SINCE_MS = 30 * 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const SinceSchema = z
  .string()
  .regex(/^\d+[mhd]$/, "Expected a positive duration in m, h, or d.")
  .superRefine((value, context) => {
    const match = /^(\d+)([mhd])$/.exec(value);
    if (!match) return;
    const amount = Number(match[1]);
    const unit = match[2];
    const multiplier =
      unit === "m"
        ? MINUTE_MS
        : unit === "h"
          ? 60 * MINUTE_MS
          : 24 * 60 * MINUTE_MS;
    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount * multiplier > MAX_SINCE_MS
    ) {
      context.addIssue({
        code: "custom",
        message: "Duration must not exceed 30 days.",
      });
    }
  });

export const RequestStatsQuerySchema = z
  .object({ since: SinceSchema.default("24h") })
  .strict();

const RequestStatsWindowSchema = z
  .object({
    since: SinceSchema,
    from: z.string().datetime(),
    to: z.string().datetime(),
  })
  .strict()
  .refine(({ from, to }) => Date.parse(from) <= Date.parse(to), {
    message: "Statistics window start must not be after its end.",
  });

const RequestStatsSummarySchema = z
  .object({
    requests: z.number().int().nonnegative(),
    errors: z.number().int().nonnegative(),
    promptTokens: z.number().int().nonnegative(),
    promptTokenRequests: z.number().int().nonnegative(),
    unreportedPromptTokenRequests: z.number().int().nonnegative(),
    cost: z.number().nonnegative().nullable(),
    unpricedRequests: z.number().int().nonnegative(),
    p50LatencyMs: z.number().nonnegative().nullable(),
    p95LatencyMs: z.number().nonnegative().nullable(),
  })
  .strict();

export const RequestStatsResponseSchema = z
  .object({
    since: SinceSchema,
    from: z.string().datetime(),
    to: z.string().datetime(),
    totals: RequestStatsSummarySchema,
    byRoute: z.array(
      RequestStatsSummarySchema.extend({ route: z.string().nullable() }).strict(),
    ),
    byModel: z.array(
      RequestStatsSummarySchema.extend({
        modelUsed: z.string().nullable(),
      }).strict(),
    ),
  })
  .strict();

export type RequestStatsWindow = z.infer<typeof RequestStatsWindowSchema>;
export type RequestStatsResponse = z.infer<typeof RequestStatsResponseSchema>;

export function resolveStatsWindow(
  query: unknown,
  now = new Date(),
): RequestStatsWindow {
  const parsedQuery = RequestStatsQuerySchema.parse(query);
  const durationMatch = /^(\d+)([mhd])$/.exec(parsedQuery.since);
  if (!durationMatch) {
    throw new Error("Validated statistics duration could not be interpreted.");
  }
  const amount = Number(durationMatch[1]);
  const unit = durationMatch[2];
  const multiplier =
    unit === "m"
      ? MINUTE_MS
      : unit === "h"
        ? 60 * MINUTE_MS
        : 24 * 60 * MINUTE_MS;
  const to = new Date(now.getTime());
  if (!Number.isFinite(to.getTime())) {
    throw new Error("Statistics reference time must be a valid date.");
  }
  return RequestStatsWindowSchema.parse({
    since: parsedQuery.since,
    from: new Date(to.getTime() - amount * multiplier).toISOString(),
    to: to.toISOString(),
  });
}

function percentile(values: readonly number[], proportion: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(proportion * sorted.length) - 1] ?? null;
}

function summarize(records: readonly RequestStatsRecord[]) {
  const latencies = records
    .flatMap((record) =>
      record.status !== "in_progress" && record.latencyMs !== null
        ? [record.latencyMs]
        : [],
    );
  const unpricedRequests = records.filter(
    (record) => !record.modelUsed?.toLowerCase().endsWith(":free"),
  ).length;

  return RequestStatsSummarySchema.parse({
    requests: records.length,
    errors: records.filter(
      (record) => record.status === "error" || record.status === "timeout",
    ).length,
    promptTokens: records.reduce(
      (sum, record) => sum + (record.promptTokens ?? 0),
      0,
    ),
    promptTokenRequests: records.filter((record) => record.promptTokens !== null)
      .length,
    unreportedPromptTokenRequests: records.filter(
      (record) => record.promptTokens === null,
    ).length,
    cost: unpricedRequests === 0 ? 0 : null,
    unpricedRequests,
    p50LatencyMs: percentile(latencies, 0.5),
    p95LatencyMs: percentile(latencies, 0.95),
  });
}

function compareNullableKeys(left: string | null, right: string | null): number {
  if (left === null) return right === null ? 0 : -1;
  if (right === null) return 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

function groupBy(
  records: readonly RequestStatsRecord[],
  keyFor: (record: RequestStatsRecord) => string | null,
): Array<{ key: string | null; records: RequestStatsRecord[] }> {
  const groups = new Map<string | null, RequestStatsRecord[]>();
  for (const record of records) {
    const key = keyFor(record);
    const group = groups.get(key);
    if (group) {
      group.push(record);
    } else {
      groups.set(key, [record]);
    }
  }
  return [...groups]
    .map(([key, groupRecords]) => ({ key, records: groupRecords }))
    .sort((left, right) => compareNullableKeys(left.key, right.key));
}

export function aggregateRequestStats(
  input: readonly RequestStatsRecord[],
  window: RequestStatsWindow,
): RequestStatsResponse {
  const parsedWindow = RequestStatsWindowSchema.parse(window);
  const records = z
    .array(RequestStatsRecordSchema)
    .parse(input)
    .filter((record) => {
      const startedAt = Date.parse(record.startedAt);
      return (
        startedAt >= Date.parse(parsedWindow.from) &&
        startedAt <= Date.parse(parsedWindow.to)
      );
    });
  const response = {
    ...parsedWindow,
    totals: summarize(records),
    byRoute: groupBy(records, (record) => record.route).map(
      ({ key, records: group }) => ({
        route: key,
        ...summarize(group),
      }),
    ),
    byModel: groupBy(records, (record) => record.modelUsed).map(
      ({ key, records: group }) => ({
        modelUsed: key,
        ...summarize(group),
      }),
    ),
  };
  return RequestStatsResponseSchema.parse(response);
}
