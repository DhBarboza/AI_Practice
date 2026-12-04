import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateRequestStats,
  resolveStatsWindow,
} from "./request-stats-service.js";
import type { RequestStatsRecord } from "../store/request-store.js";

const now = new Date("2026-01-03T00:00:00.000Z");

function request(
  overrides: Partial<RequestStatsRecord> = {},
): RequestStatsRecord {
  return {
    startedAt: "2026-01-02T12:00:00.000Z",
    route: "react",
    modelUsed: "vendor/model:free",
    status: "ok",
    promptTokens: 100,
    latencyMs: 100,
    ...overrides,
  };
}

test("statistics window defaults to 24h and accepts bounded durations", () => {
  assert.deepEqual(resolveStatsWindow({}, now), {
    since: "24h",
    from: "2026-01-02T00:00:00.000Z",
    to: "2026-01-03T00:00:00.000Z",
  });
  assert.equal(resolveStatsWindow({ since: "30d" }, now).since, "30d");
  assert.equal(resolveStatsWindow({ since: "01h" }, now).since, "01h");
  assert.equal(resolveStatsWindow({ since: "15m" }, now).from, "2026-01-02T23:45:00.000Z");
});

test("statistics window rejects invalid, over-limit, and unknown query values", () => {
  for (const query of [
    { since: "0h" },
    { since: "-1h" },
    { since: "31d" },
    { since: "24hours" },
    { since: ["24h"] },
    { since: "24h", extra: "value" },
  ]) {
    assert.throws(() => resolveStatsWindow(query, now));
  }
});

test("request statistics include inclusive time boundaries and count only terminal errors", () => {
  const window = resolveStatsWindow({ since: "24h" }, now);
  const result = aggregateRequestStats(
    [
      request({ startedAt: window.from, status: "timeout" }),
      request({ startedAt: window.to, status: "in_progress", latencyMs: 999 }),
      request({ startedAt: "2026-01-01T23:59:59.999Z", status: "error" }),
      request({ startedAt: "2026-01-03T00:00:00.001Z", status: "error" }),
    ],
    window,
  );

  assert.equal(result.totals.requests, 2);
  assert.equal(result.totals.errors, 1);
  assert.equal(result.totals.p95LatencyMs, 100);
});

test("pending approvals count as completed requests but not errors", () => {
  const result = aggregateRequestStats(
    [
      request({
        status: "pending_approval",
        latencyMs: 25,
        promptTokens: 50,
      }),
    ],
    resolveStatsWindow({ since: "24h" }, now),
  );

  assert.equal(result.totals.requests, 1);
  assert.equal(result.totals.errors, 0);
  assert.equal(result.totals.promptTokens, 50);
  assert.equal(result.totals.p50LatencyMs, 25);
});

test("request statistics report missing tokens, unknown costs, and nearest-rank percentiles", () => {
  const window = resolveStatsWindow({ since: "24h" }, now);
  const result = aggregateRequestStats(
    [
      request({ modelUsed: "vendor/model-paid", promptTokens: null, latencyMs: 10 }),
      request({ modelUsed: null, promptTokens: 20, latencyMs: 20, status: "error" }),
      request({ modelUsed: "vendor/other:FREE", promptTokens: 30, latencyMs: 30 }),
      request({ modelUsed: "vendor/model:free", latencyMs: null }),
      request({ modelUsed: "vendor/model:free", latencyMs: 40 }),
    ],
    window,
  );

  assert.equal(result.totals.promptTokens, 250);
  assert.equal(result.totals.promptTokenRequests, 4);
  assert.equal(result.totals.unreportedPromptTokenRequests, 1);
  assert.equal(result.totals.cost, null);
  assert.equal(result.totals.unpricedRequests, 2);
  assert.equal(result.totals.p50LatencyMs, 20);
  assert.equal(result.totals.p95LatencyMs, 40);
});

test("empty request statistics return zero totals and null percentiles", () => {
  const result = aggregateRequestStats(
    [],
    resolveStatsWindow({}, now),
  );

  assert.deepEqual(result.totals, {
    requests: 0,
    errors: 0,
    promptTokens: 0,
    promptTokenRequests: 0,
    unreportedPromptTokenRequests: 0,
    cost: 0,
    unpricedRequests: 0,
    p50LatencyMs: null,
    p95LatencyMs: null,
  });
  assert.deepEqual(result.byRoute, []);
  assert.deepEqual(result.byModel, []);
});

test("request statistics group null and named routes and models in deterministic order", () => {
  const result = aggregateRequestStats(
    [
      request({ route: "react", modelUsed: "vendor/z:free", promptTokens: 10 }),
      request({
        route: null,
        modelUsed: "vendor/a-paid",
        status: "timeout",
        promptTokens: null,
        latencyMs: 40,
      }),
      request({
        route: "plan-and-execute",
        modelUsed: null,
        status: "error",
        promptTokens: 30,
        latencyMs: null,
      }),
    ],
    resolveStatsWindow({ since: "24h" }, now),
  );

  assert.deepEqual(
    result.byRoute.map(({ route }) => route),
    [null, "plan-and-execute", "react"],
  );
  assert.deepEqual(
    result.byModel.map(({ modelUsed }) => modelUsed),
    [null, "vendor/a-paid", "vendor/z:free"],
  );
  assert.equal(result.byRoute[0]?.errors, 1);
  assert.equal(result.byRoute[0]?.promptTokens, 0);
  assert.equal(result.byRoute[0]?.cost, null);
  assert.equal(result.byRoute[0]?.p50LatencyMs, 40);
  assert.equal(result.byRoute[0]?.p95LatencyMs, 40);
  assert.equal(result.byRoute[2]?.cost, 0);
  assert.equal(result.byRoute[2]?.promptTokens, 10);
  assert.equal(result.byRoute[2]?.p50LatencyMs, 100);
  assert.equal(result.byModel[0]?.unpricedRequests, 1);
  assert.equal(result.byModel[1]?.p95LatencyMs, 40);
  assert.equal(result.byModel[2]?.cost, 0);
});
