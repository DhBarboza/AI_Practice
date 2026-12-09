import assert from "node:assert/strict";
import test from "node:test";
import { createLogger, LogMetadataSchema, LogRecordSchema } from "./logger.js";

test("event logger emits one JSON metadata object per line", () => {
  const lines: string[] = [];
  const logger = createLogger((line) => lines.push(line));

  logger.info({
    requestId: "req-1",
    node: "resposta",
    type: "done",
    route: "react",
    tokens: null,
  });

  assert.equal(lines.length, 1);
  assert.equal(lines[0]?.includes("\n"), false);
  const record = LogRecordSchema.parse(JSON.parse(lines[0] ?? ""));
  assert.equal(record.requestId, "req-1");
  assert.equal(record.node, "resposta");
  assert.equal(record.type, "done");
  assert.equal(record.route, "react");
  assert.equal(record.tokens, null);
  assert.equal(record.level, "info");
});

test("event logger rejects payload and raw-error fields", () => {
  const payloadMetadata: unknown = {
    type: "trace",
    payload: { message: "private request content" },
  };
  const rawErrorMetadata: unknown = {
    type: "failed",
    rawError: "provider response must stay private",
  };

  assert.throws(() => LogMetadataSchema.parse(payloadMetadata));
  assert.throws(() => LogMetadataSchema.parse(rawErrorMetadata));
});

test("logger accepts the team route but rejects trace and blackboard payloads", () => {
  assert.equal(
    LogMetadataSchema.safeParse({
      type: "done",
      route: "team",
    }).success,
    true,
  );
  assert.equal(
    LogMetadataSchema.safeParse({
      type: "trace",
      route: "team",
      trace: [{ type: "handoff" }],
    }).success,
    false,
  );
  assert.equal(
    LogMetadataSchema.safeParse({
      type: "state",
      blackboard: { requestContext: "private" },
    }).success,
    false,
  );
});
