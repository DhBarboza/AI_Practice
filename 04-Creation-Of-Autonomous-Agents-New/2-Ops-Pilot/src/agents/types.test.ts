import assert from "node:assert/strict";
import test from "node:test";
import {
  RouteDecisionSchema,
  TraceEventSchema,
} from "./types.js";

test("accepts team as a route decision", () => {
  assert.deepEqual(
    RouteDecisionSchema.parse({
      route: "team",
      reason: "The request requires coordinated incident work.",
    }),
    {
      route: "team",
      reason: "The request requires coordinated incident work.",
    },
  );
});

test("validates strict team handoff trace events", () => {
  const handoff = {
    node: "team-supervisor",
    type: "handoff",
    source: "supervisor",
    destination: "analyst",
    brief: "Collect factual evidence.",
  };
  assert.deepEqual(TraceEventSchema.parse(handoff), handoff);

  for (const invalid of [
    { ...handoff, destination: "supervisor" },
    { ...handoff, brief: "" },
    { ...handoff, destination: undefined },
    { ...handoff, from: "supervisor", source: undefined },
  ]) {
    assert.equal(TraceEventSchema.safeParse(invalid).success, false);
  }
});
