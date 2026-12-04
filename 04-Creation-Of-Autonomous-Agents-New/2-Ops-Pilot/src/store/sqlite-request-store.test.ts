import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { emptyContextMetrics } from "../context/tokens.js";
import type { TraceEvent } from "../agents/types.js";
import { SqliteRequestStore } from "./sqlite-request-store.js";

const startedAt = "2026-01-02T03:04:05.000Z";
const completedAt = "2026-01-02T03:04:06.000Z";

function createRequestStore() {
  return new SqliteRequestStore(":memory:");
}

test("SQLite request store starts incomplete requests without fabricated metrics", () => {
  const store = createRequestStore();
  try {
    store.start({ id: "req-started", startedAt });

    assert.deepEqual(store.get("req-started"), {
      id: "req-started",
      userId: null,
      route: null,
      modelUsed: null,
      promptTokens: null,
      latencyMs: null,
      status: "in_progress",
      startedAt,
      completedAt: null,
      httpStatus: null,
      metrics: null,
      failureCategory: null,
      trace: [],
    });
  } finally {
    store.close();
  }
});

test("SQLite request store atomically persists successful metrics and trace", () => {
  const store = createRequestStore();
  const trace: TraceEvent[] = [
    {
      node: "router",
      type: "route",
      route: "react",
      reason: "Deterministic route.",
    },
    { node: "react", type: "answer", content: "Answer" },
  ];
  const metrics = {
    llmCalls: 1,
    latencyMs: 2,
    modelUsed: "test-model",
    historyMessages: 0,
    ...emptyContextMetrics(),
    promptTokens: 17,
  };
  try {
    store.start({ id: "req-success", startedAt });
    store.finish(
      {
        id: "req-success",
        userId: "user-1",
        route: "react",
        modelUsed: "test-model",
        promptTokens: 17,
        latencyMs: 2,
        status: "ok",
        completedAt,
        httpStatus: 200,
        metrics,
        failureCategory: null,
      },
      trace,
    );

    assert.deepEqual(store.get("req-success"), {
      id: "req-success",
      userId: "user-1",
      route: "react",
      modelUsed: "test-model",
      promptTokens: 17,
      latencyMs: 2,
      status: "ok",
      startedAt,
      completedAt,
      httpStatus: 200,
      metrics,
      failureCategory: null,
      trace,
    });
  } finally {
    store.close();
  }
});

test("SQLite request store preserves null usage and unmarked failures", () => {
  const store = createRequestStore();
  try {
    store.start({ id: "req-failed", startedAt });
    store.finish(
      {
        id: "req-failed",
        userId: "user-1",
        route: null,
        modelUsed: null,
        promptTokens: null,
        latencyMs: null,
        status: "error",
        completedAt,
        httpStatus: 500,
        metrics: null,
        failureCategory: "internal_error",
      },
      [],
    );

    const request = store.get("req-failed");
    assert.equal(request?.status, "error");
    assert.equal(request?.promptTokens, null);
    assert.equal(request?.metrics, null);
    assert.equal(request?.failureCategory, "internal_error");
  } finally {
    store.close();
  }
});

test("SQLite request stats query returns only its strict projection and inclusive time bounds", () => {
  const store = createRequestStore();
  const lower = "2026-01-02T03:04:05.000Z";
  const upper = "2026-01-02T03:04:07.000Z";
  try {
    store.start({ id: "req-lower", startedAt: lower });
    store.start({ id: "req-upper", startedAt: upper });
    store.start({ id: "req-before", startedAt: "2026-01-02T03:04:04.999Z" });
    store.start({ id: "req-after", startedAt: "2026-01-02T03:04:07.001Z" });
    store.finish(
      {
        id: "req-upper",
        userId: null,
        route: null,
        modelUsed: null,
        promptTokens: null,
        latencyMs: null,
        status: "error",
        completedAt: "2026-01-02T03:04:08.000Z",
        httpStatus: 500,
        metrics: null,
        failureCategory: "internal_error",
      },
      [],
    );

    const records = store.listStartedBetween(lower, upper);
    assert.deepEqual(records, [
      {
        startedAt: lower,
        route: null,
        modelUsed: null,
        status: "in_progress",
        promptTokens: null,
        latencyMs: null,
      },
      {
        startedAt: upper,
        route: null,
        modelUsed: null,
        status: "error",
        promptTokens: null,
        latencyMs: null,
      },
    ]);
  } finally {
    store.close();
  }
});

test("SQLite request store rejects finalization for an unknown request", () => {
  const store = createRequestStore();
  try {
    assert.throws(() =>
      store.finish(
        {
          id: "req-missing",
          userId: null,
          route: null,
          modelUsed: null,
          promptTokens: null,
          latencyMs: null,
          status: "error",
          completedAt,
          httpStatus: 500,
          metrics: null,
          failureCategory: "internal_error",
        },
        [],
      ),
    );
  } finally {
    store.close();
  }
});

test("SQLite request store survives restart and orders tied timestamps by sequence", () => {
  const directory = mkdtempSync(join(tmpdir(), "opspilot-request-store-"));
  const databasePath = join(directory, "requests.db");
  const trace: TraceEvent[] = [
    {
      node: "router",
      type: "route",
      route: "react",
      reason: "Persisted route.",
    },
    {
      node: "react",
      type: "action",
      tool: "lookup",
      args: { apiKey: "must-not-persist" },
    },
    { node: "react", type: "answer", content: "Persisted answer." },
  ];
  let store: SqliteRequestStore | undefined;

  try {
    store = new SqliteRequestStore(databasePath);
    store.start({ id: "req-restart", startedAt });
    store.finish(
      {
        id: "req-restart",
        userId: "user-1",
        route: "react",
        modelUsed: "test-model",
        promptTokens: null,
        latencyMs: 2,
        status: "ok",
        completedAt,
        httpStatus: 200,
        metrics: {
          llmCalls: 1,
          latencyMs: 2,
          modelUsed: "test-model",
          historyMessages: 0,
          ...emptyContextMetrics(),
        },
        failureCategory: null,
      },
      trace,
    );
    store.close();
    store = undefined;

    const maintenanceDb = new DatabaseSync(databasePath);
    maintenanceDb
      .prepare("UPDATE trace_events SET occurred_at = ? WHERE request_id = ?")
      .run(completedAt, "req-restart");
    maintenanceDb.close();

    store = new SqliteRequestStore(databasePath);
    const restored = store.get("req-restart");
    assert.equal(restored?.status, "ok");
    assert.equal(restored?.promptTokens, null);
    assert.deepEqual(
      restored?.trace.map(({ node, type }) => `${node}:${type}`),
      ["router:route", "react:action", "react:answer"],
    );
    const actionEvent = restored?.trace[1];
    assert.ok(actionEvent?.type === "action");
    assert.deepEqual(actionEvent.args, { apiKey: "[REDACTED]" });
    assert.deepEqual(restored?.trace[2], trace[2]);
  } finally {
    store?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("SQLite request store migrates existing request and trace rows and finalizes HTTP 202 outcomes", () => {
  const directory = mkdtempSync(join(tmpdir(), "opspilot-request-migration-"));
  const databasePath = join(directory, "requests.db");
  const legacyDb = new DatabaseSync(databasePath, {
    enableForeignKeyConstraints: true,
  });
  legacyDb.exec(`
    CREATE TABLE requests (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      route TEXT CHECK (route IS NULL OR route IN ('react', 'plan-and-execute', 'reflect')),
      model_used TEXT,
      prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
      latency_ms REAL CHECK (latency_ms IS NULL OR latency_ms >= 0),
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'ok', 'error', 'timeout')),
      started_at TEXT NOT NULL,
      completed_at TEXT,
      http_status INTEGER CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
      metrics_json TEXT,
      failure_category TEXT,
      CHECK (
        (status = 'in_progress' AND completed_at IS NULL AND http_status IS NULL)
        OR
        (status != 'in_progress' AND completed_at IS NOT NULL AND http_status IS NOT NULL)
      ),
      CHECK (status != 'ok' OR (http_status = 200 AND metrics_json IS NOT NULL)),
      CHECK (status != 'timeout' OR http_status = 504),
      CHECK (status != 'error' OR http_status != 200)
    );
    CREATE TABLE trace_events (
      request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL CHECK (seq >= 0),
      occurred_at TEXT NOT NULL,
      node TEXT NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (request_id, seq)
    );
    INSERT INTO requests VALUES (
      'req-legacy', 'user-1', 'react', 'test-model', NULL, 2,
      'ok', '${startedAt}', '${completedAt}', 200,
      '{"llmCalls":1,"latencyMs":2,"modelUsed":"test-model","historyMessages":0,"promptTokens":null,"contextBreakdown":{"estimated":true,"total":0,"sources":{"currentMessage":0,"conversationHistory":0,"recalledMemories":0,"agentInstructions":0,"operationalToolContext":0}}}',
      NULL
    );
    INSERT INTO trace_events VALUES (
      'req-legacy', 0, '${completedAt}', 'router', 'route',
      '{"node":"router","type":"route","route":"react","reason":"legacy route"}'
    );
  `);
  legacyDb.close();

  const store = new SqliteRequestStore(databasePath);
  try {
    const restored = store.get("req-legacy");
    assert.equal(restored?.status, "ok");
    assert.equal(restored?.trace.length, 1);
    assert.equal(restored?.trace[0]?.type, "route");

    store.start({ id: "req-pending", startedAt });
    const metrics = {
      llmCalls: 1,
      latencyMs: 2,
      modelUsed: "test-model",
      historyMessages: 0,
      ...emptyContextMetrics(),
    };
    store.finish(
      {
        id: "req-pending",
        userId: "user-1",
        route: "react",
        modelUsed: "test-model",
        promptTokens: null,
        latencyMs: 2,
        status: "pending_approval",
        completedAt,
        httpStatus: 202,
        metrics,
        failureCategory: null,
      },
      [],
    );

    assert.equal(store.get("req-pending")?.status, "pending_approval");
    assert.equal(
      store.listStartedBetween(startedAt, completedAt).find(
        ({ status }) => status === "pending_approval",
      )?.status,
      "pending_approval",
    );
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
