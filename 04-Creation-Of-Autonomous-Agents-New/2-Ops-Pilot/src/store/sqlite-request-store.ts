import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { StatementSync } from "node:sqlite";
import { z } from "zod";
import { redactTraceEvent } from "../obs/trace-redaction.js";
import {
  RequestCompletionSchema,
  RequestRecordSchema,
  RequestStartSchema,
  RequestStatsRecordSchema,
  RequestWithTraceSchema,
  TraceEventRecordSchema,
} from "./request-store.js";
import type {
  RequestCompletion,
  RequestRecord,
  RequestStart,
  RequestStatsRecord,
  RequestStore,
  RequestWithTrace,
  TraceEvent,
} from "./request-store.js";
import { DEFAULT_OPSPILOT_DB_PATH } from "./sqlite-ops-store.js";

const RequestRowSchema = z
  .object({
    id: z.string(),
    user_id: z.string().nullable(),
    route: z.string().nullable(),
    model_used: z.string().nullable(),
    prompt_tokens: z.number().nullable(),
    latency_ms: z.number().nullable(),
    status: z.string(),
    started_at: z.string(),
    completed_at: z.string().nullable(),
    http_status: z.number().nullable(),
    metrics_json: z.string().nullable(),
    failure_category: z.string().nullable(),
  })
  .strict();

const TraceEventRowSchema = z
  .object({
    request_id: z.string(),
    seq: z.number(),
    occurred_at: z.string(),
    node: z.string(),
    type: z.string(),
    payload_json: z.string(),
  })
  .strict();

const RequestStatsRowSchema = z
  .object({
    route: z.string().nullable(),
    model_used: z.string().nullable(),
    status: z.string(),
    started_at: z.string(),
    prompt_tokens: z.number().nullable(),
    latency_ms: z.number().nullable(),
  })
  .strict();

const RequestStatsWindowSchema = z
  .object({
    from: z.string().datetime(),
    to: z.string().datetime(),
  })
  .strict()
  .refine(({ from, to }) => Date.parse(from) <= Date.parse(to), {
    message: "Statistics window start must not be after its end.",
  });

function parseJson(value: string): unknown {
  return JSON.parse(value) as unknown;
}

function parseRequestRow(row: unknown): RequestRecord {
  const parsed = RequestRowSchema.parse(row);
  return RequestRecordSchema.parse({
    id: parsed.id,
    userId: parsed.user_id,
    route: parsed.route,
    modelUsed: parsed.model_used,
    promptTokens: parsed.prompt_tokens,
    latencyMs: parsed.latency_ms,
    status: parsed.status,
    startedAt: parsed.started_at,
    completedAt: parsed.completed_at,
    httpStatus: parsed.http_status,
    metrics:
      parsed.metrics_json === null ? null : parseJson(parsed.metrics_json),
    failureCategory: parsed.failure_category,
  });
}

export function initializeSqliteRequestSchema(db: DatabaseSync): void {
  const existingRequestTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'requests'")
    .get();
  if (existingRequestTable !== undefined) {
    const schema = z.object({ sql: z.string() }).parse(existingRequestTable).sql;
    if (!schema.includes("'pending_approval'")) {
      migrateRequestStatus(db);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      route TEXT CHECK (route IS NULL OR route IN ('react', 'plan-and-execute', 'reflect')),
      model_used TEXT,
      prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
      latency_ms REAL CHECK (latency_ms IS NULL OR latency_ms >= 0),
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'ok', 'pending_approval', 'error', 'timeout')),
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
      CHECK (status != 'pending_approval' OR (http_status = 202 AND metrics_json IS NOT NULL)),
      CHECK (status != 'timeout' OR http_status = 504),
      CHECK (status != 'error' OR http_status != 200)
    );

    CREATE TABLE IF NOT EXISTS trace_events (
      request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL CHECK (seq >= 0),
      occurred_at TEXT NOT NULL,
      node TEXT NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (request_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_requests_started_at
      ON requests (started_at);
  `);
}

function migrateRequestStatus(db: DatabaseSync): void {
  const foreignKeyState = z
    .object({ foreign_keys: z.number().int().min(0).max(1) })
    .parse(db.prepare("PRAGMA foreign_keys").get()).foreign_keys;
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
      CREATE TABLE requests_next (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT,
        route TEXT CHECK (route IS NULL OR route IN ('react', 'plan-and-execute', 'reflect')),
        model_used TEXT,
        prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
        latency_ms REAL CHECK (latency_ms IS NULL OR latency_ms >= 0),
        status TEXT NOT NULL CHECK (status IN ('in_progress', 'ok', 'pending_approval', 'error', 'timeout')),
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
        CHECK (status != 'pending_approval' OR (http_status = 202 AND metrics_json IS NOT NULL)),
        CHECK (status != 'timeout' OR http_status = 504),
        CHECK (status != 'error' OR http_status != 200)
      );
      INSERT INTO requests_next (
        id, user_id, route, model_used, prompt_tokens, latency_ms, status,
        started_at, completed_at, http_status, metrics_json, failure_category
      )
      SELECT
        id, user_id, route, model_used, prompt_tokens, latency_ms, status,
        started_at, completed_at, http_status, metrics_json, failure_category
      FROM requests;
      DROP TABLE requests;
      ALTER TABLE requests_next RENAME TO requests;
      CREATE INDEX IF NOT EXISTS idx_requests_started_at
        ON requests (started_at);
    `);
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Request schema migration failed and could not be rolled back.",
      );
    }
    throw error;
  } finally {
    db.exec(
      foreignKeyState === 1
        ? "PRAGMA foreign_keys = ON"
        : "PRAGMA foreign_keys = OFF",
    );
  }
}

export class SqliteRequestStore implements RequestStore {
  private readonly db: DatabaseSync;
  private readonly insertRequest: StatementSync;
  private readonly finalizeRequest: StatementSync;
  private readonly insertTraceEvent: StatementSync;
  private readonly selectRequest: StatementSync;
  private readonly selectTraceEvents: StatementSync;
  private readonly selectStats: StatementSync;
  private closed = false;

  constructor(path = process.env.OPSPILOT_DB ?? DEFAULT_OPSPILOT_DB_PATH) {
    const databasePath = z.string().trim().min(1).parse(path);
    if (databasePath !== ":memory:") {
      mkdirSync(dirname(resolve(databasePath)), { recursive: true });
    }

    this.db = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
    });

    try {
      initializeSqliteRequestSchema(this.db);
    } catch (error) {
      this.db.close();
      throw error;
    }

    this.insertRequest = this.db.prepare(
      `INSERT INTO requests (
         id, user_id, route, model_used, prompt_tokens, latency_ms, status,
         started_at, completed_at, http_status, metrics_json, failure_category
       ) VALUES (?, NULL, NULL, NULL, NULL, NULL, 'in_progress', ?, NULL, NULL, NULL, NULL)`,
    );
    this.finalizeRequest = this.db.prepare(
      `UPDATE requests
       SET user_id = ?, route = ?, model_used = ?, prompt_tokens = ?,
           latency_ms = ?, status = ?, completed_at = ?, http_status = ?,
           metrics_json = ?, failure_category = ?
       WHERE id = ? AND status = 'in_progress'`,
    );
    this.insertTraceEvent = this.db.prepare(
      `INSERT INTO trace_events (
         request_id, seq, occurred_at, node, type, payload_json
       ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    this.selectRequest = this.db.prepare(
      `SELECT id, user_id, route, model_used, prompt_tokens, latency_ms, status,
              started_at, completed_at, http_status, metrics_json, failure_category
       FROM requests WHERE id = ?`,
    );
    this.selectTraceEvents = this.db.prepare(
      `SELECT request_id, seq, occurred_at, node, type, payload_json
       FROM trace_events WHERE request_id = ? ORDER BY seq ASC`,
    );
    this.selectStats = this.db.prepare(
      `SELECT started_at, route, model_used, status, prompt_tokens, latency_ms
       FROM requests
       WHERE started_at >= ? AND started_at <= ?
       ORDER BY started_at ASC, id ASC`,
    );
  }

  start(request: RequestStart): void {
    const parsedRequest = RequestStartSchema.parse(request);
    this.insertRequest.run(parsedRequest.id, parsedRequest.startedAt);
  }

  finish(request: RequestCompletion, trace: readonly TraceEvent[]): void {
    const parsedRequest = RequestCompletionSchema.parse(request);
    const occurredAt = new Date().toISOString();
    const events = trace.map((event, seq) => {
      const payload = redactTraceEvent(event);
      return TraceEventRecordSchema.parse({
        requestId: parsedRequest.id,
        seq,
        occurredAt,
        node: payload.node,
        type: payload.type,
        payload,
      });
    });

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.finalizeRequest.run(
        parsedRequest.userId,
        parsedRequest.route,
        parsedRequest.modelUsed,
        parsedRequest.promptTokens,
        parsedRequest.latencyMs,
        parsedRequest.status,
        parsedRequest.completedAt,
        parsedRequest.httpStatus,
        parsedRequest.metrics === null
          ? null
          : JSON.stringify(parsedRequest.metrics),
        parsedRequest.failureCategory,
        parsedRequest.id,
      );
      if (Number(result.changes) !== 1) {
        throw new Error("Request is missing or has already been finalized.");
      }

      for (const event of events) {
        this.insertTraceEvent.run(
          event.requestId,
          event.seq,
          event.occurredAt,
          event.node,
          event.type,
          JSON.stringify(event.payload),
        );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "Request finalization failed and its transaction could not be rolled back.",
        );
      }
      throw error;
    }
  }

  get(id: string): RequestWithTrace | null {
    const requestId = z.string().trim().min(1).parse(id);
    const row = this.selectRequest.get(requestId);
    if (row === undefined) {
      return null;
    }

    const request = parseRequestRow(row);
    const trace = this.selectTraceEvents.all(requestId).map((storedRow) => {
      const event = TraceEventRowSchema.parse(storedRow);
      const parsedEvent = TraceEventRecordSchema.parse({
        requestId: event.request_id,
        seq: event.seq,
        occurredAt: event.occurred_at,
        node: event.node,
        type: event.type,
        payload: parseJson(event.payload_json),
      });
      return parsedEvent.payload;
    });
    return RequestWithTraceSchema.parse({ ...request, trace });
  }

  listStartedBetween(from: string, to: string): RequestStatsRecord[] {
    const window = RequestStatsWindowSchema.parse({ from, to });
    return this.selectStats.all(window.from, window.to).map((row) => {
      const request = RequestStatsRowSchema.parse(row);
      return RequestStatsRecordSchema.parse({
        startedAt: request.started_at,
        route: request.route,
        modelUsed: request.model_used,
        status: request.status,
        promptTokens: request.prompt_tokens,
        latencyMs: request.latency_ms,
      });
    });
  }

  close(): void {
    if (this.closed) return;
    this.db.close();
    this.closed = true;
  }
}
