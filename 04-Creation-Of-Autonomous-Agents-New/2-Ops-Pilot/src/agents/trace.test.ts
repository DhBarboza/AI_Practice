import assert from "node:assert/strict";
import test from "node:test";
import { formatTrace } from "./trace.js";
import { TraceEventSchema } from "./types.js";

test("trace formatter renders typed events in deterministic order", () => {
  assert.equal(
    formatTrace([
      { node: "react", type: "thought", content: "Choose an alert lookup." },
      { node: "plan-and-execute", type: "plan", content: "Check active alerts" },
      {
        node: "react",
        type: "action",
        tool: "list_alerts",
        args: { status: "firing" },
      },
      {
        node: "react",
        type: "observation",
        tool: "list_alerts",
        content: '[{"id":"alert-001"}]',
      },
      { node: "reflect", type: "critique", content: "The result includes one alert." },
      { node: "react", type: "answer", content: "One alert is firing." },
    ]),
    [
      "[01] THOUGHT [react]: Choose an alert lookup.",
      "[02] PLAN [plan-and-execute]: Check active alerts",
      '[03] ACTION [react] list_alerts({"status":"firing"})',
      '[04] OBSERVATION [react] list_alerts: [{"id":"alert-001"}]',
      "[05] CRITIQUE [reflect]: The result includes one alert.",
      "[06] ANSWER [react]: One alert is firing.",
    ].join("\n"),
  );
});

test("trace schema and formatter handle route events with node attribution", () => {
  const routeEvent = {
    node: "router",
    type: "route",
    route: "react",
    reason: "Direct query for alerts.",
  } as const;
  assert.deepEqual(TraceEventSchema.parse(routeEvent), routeEvent);
  assert.equal(
    formatTrace([routeEvent]),
    "[01] ROUTE [router] react: Direct query for alerts.",
  );

  const overrideEvent = {
    node: "router",
    type: "route",
    route: "plan-and-execute",
    reason: "Manual override.",
    override: true,
  } as const;
  assert.deepEqual(TraceEventSchema.parse(overrideEvent), overrideEvent);
  assert.equal(
    formatTrace([overrideEvent]),
    "[01] ROUTE [router] plan-and-execute: Manual override. [override]",
  );
});

test("trace schema and formatter handle summary refresh events without summary content", () => {
  const event = {
    node: "context",
    type: "summarize",
    messagesSummarized: 8,
    estimatedTokens: 148,
  } as const;
  assert.deepEqual(TraceEventSchema.parse(event), event);
  assert.equal(
    formatTrace([event]),
    "[01] SUMMARIZE [context] messages=8 estimatedTokens=148",
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      ...event,
      messagesSummarized: 0,
    }),
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      ...event,
      estimatedTokens: -1,
    }),
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      ...event,
      summary: "must not be exposed",
    }),
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      type: "answer",
      content: "Missing node attribution.",
    }),
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      node: " ",
      type: "answer",
      content: "Invalid node attribution.",
    }),
  );
});

test("fallback trace events identify the model transition without exposing errors", () => {
  const event = {
    node: "router",
    type: "fallback",
    primaryModel: "primary-model",
    fallbackModel: "reserve-model",
    failureCategory: "primary_exhausted",
  } as const;

  assert.deepEqual(TraceEventSchema.parse(event), event);
  assert.equal(
    formatTrace([event]),
    "[01] FALLBACK [router] primary-model -> reserve-model (primary_exhausted)",
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      ...event,
      providerError: "raw response",
    }),
  );
  assert.throws(() =>
    TraceEventSchema.parse({
      ...event,
      fallbackModel: " ",
    }),
  );
});
