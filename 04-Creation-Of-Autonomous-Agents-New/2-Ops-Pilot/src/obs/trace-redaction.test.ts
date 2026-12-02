import assert from "node:assert/strict";
import test from "node:test";
import { TraceEventSchema } from "../agents/types.js";
import { redactTraceEvent } from "./trace-redaction.js";

test("trace redaction recursively removes secret fields and credential strings", () => {
  const event = TraceEventSchema.parse({
    node: "react",
    type: "action",
    tool: "lookup",
    args: {
      apiKey: "private-value",
      "X-Api-Key": "private-header-value",
      nested: {
        authorization: "Bearer private-token",
        harmless: "retain this value",
      },
      text: "provider returned sk-123456789012345678901234 and api_key=inline-secret",
    },
  });

  assert.deepEqual(redactTraceEvent(event), {
    node: "react",
    type: "action",
    tool: "lookup",
    args: {
      apiKey: "[REDACTED]",
      "X-Api-Key": "[REDACTED]",
      nested: {
        authorization: "[REDACTED]",
        harmless: "retain this value",
      },
      text: "provider returned [REDACTED] and api_key=[REDACTED]",
    },
  });
});
