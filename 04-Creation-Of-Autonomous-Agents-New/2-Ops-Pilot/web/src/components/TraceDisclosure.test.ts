import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { TraceEventSchema } from "../api/schemas.js";
import TraceDisclosure from "./TraceDisclosure.js";

test("renders supported trace events once and in response order", () => {
  const trace = [
    { node: "router", type: "route", route: "react", reason: "direct" },
    { node: "react", type: "thought", content: "Check alerts." },
    { node: "react", type: "plan", content: "List alerts." },
    { node: "react", type: "critique", content: "The result is sufficient." },
    { node: "react", type: "action", tool: "list_alerts", args: {} },
    {
      node: "react",
      type: "observation",
      tool: "list_alerts",
      content: "No active alerts.",
    },
    {
      node: "context",
      type: "summarize",
      messagesSummarized: 2,
      estimatedTokens: 6,
    },
    {
      node: "react",
      type: "fallback",
      primaryModel: "primary",
      fallbackModel: "reserve",
      failureCategory: "primary_exhausted",
    },
    {
      node: "team-supervisor",
      type: "handoff",
      source: "supervisor",
      destination: "analyst",
      brief: "Collect factual evidence.",
    },
    {
      node: "team-supervisor",
      type: "handoff",
      source: "supervisor",
      destination: "executor",
      brief: "Resolve the approved incident.",
    },
  ].map((event) => TraceEventSchema.parse(event));

  const html = renderToStaticMarkup(
    createElement(TraceDisclosure, { trace }),
  );
  const positions = [
    "route",
    "thought",
    "plan",
    "critique",
    "action",
    "observation",
    "summarize",
    "fallback",
    "handoff",
  ].map((type) => html.indexOf(`data-trace-type="${type}"`));

  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.match(html, /list_alerts/);
  assert.match(html, /messagesSummarized/);
  assert.equal((html.match(/data-trace-type="handoff"/g) ?? []).length, 2);
  assert.ok(
    html.indexOf("Collect factual evidence.") <
      html.indexOf("Resolve the approved incident."),
  );
  assert.match(html, /supervisor/);
  assert.match(html, /analyst/);
  assert.match(html, /executor/);
});

test("shows an explicit empty-trace state", () => {
  const html = renderToStaticMarkup(
    createElement(TraceDisclosure, { trace: [] }),
  );

  assert.match(html, /Nenhum evento de raciocínio disponível/);
});

test("renders unknown trace data as escaped text", () => {
  const trace = [
    TraceEventSchema.parse({
      node: "future-node",
      type: "future-event",
      detail: "<script>unsafe()</script>",
    }),
  ];
  const html = renderToStaticMarkup(
    createElement(TraceDisclosure, { trace }),
  );

  assert.match(html, /future-event/);
  assert.doesNotMatch(html, /<script>unsafe\(\)<\/script>/);
  assert.match(html, /&lt;script&gt;unsafe/);
});
