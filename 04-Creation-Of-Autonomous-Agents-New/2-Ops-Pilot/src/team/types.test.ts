import assert from "node:assert/strict";
import test from "node:test";
import {
  TeamBlackboardSchema,
  TeamRoleResultSchema,
  TeamSupervisorDecisionSchema,
} from "./types.js";

const blackboard = {
  requestContext: "Investigate the active incident.",
  findings: [],
  uncertainties: [],
  plan: [],
  operationOutcomes: [],
  handoffCount: 0,
  approvalPending: false,
  status: "running",
};

test("validates fixed supervisor decisions and non-empty briefs", () => {
  for (const next of ["analyst", "planner", "executor", "finish"] as const) {
    assert.deepEqual(
      TeamSupervisorDecisionSchema.parse({ next, brief: "Continue the task." }),
      { next, brief: "Continue the task." },
    );
  }

  for (const next of ["analista", "planejador", "done", "other"]) {
    assert.equal(
      TeamSupervisorDecisionSchema.safeParse({
        next,
        brief: "Continue the task.",
      }).success,
      false,
    );
  }
  assert.equal(
    TeamSupervisorDecisionSchema.safeParse({
      next: "finish",
      brief: "   ",
    }).success,
    false,
  );
});

test("validates blackboard bounds and documented lifecycle statuses", () => {
  for (const handoffCount of [0, 1, 8]) {
    assert.equal(
      TeamBlackboardSchema.safeParse({ ...blackboard, handoffCount }).success,
      true,
    );
  }
  for (const handoffCount of [-1, 9, 1.5]) {
    assert.equal(
      TeamBlackboardSchema.safeParse({ ...blackboard, handoffCount }).success,
      false,
    );
  }
  for (const status of [
    "running",
    "finished",
    "partial",
    "pending_approval",
  ] as const) {
    assert.equal(
      TeamBlackboardSchema.safeParse({ ...blackboard, status }).success,
      true,
    );
  }
  assert.equal(
    TeamBlackboardSchema.safeParse({
      ...blackboard,
      unexpected: "must not enter state",
    }).success,
    false,
  );
});

test("role result schemas keep each role's contribution distinct", () => {
  assert.equal(
    TeamRoleResultSchema.safeParse({
      role: "analyst",
      findings: ["Three alerts are firing."],
      uncertainties: ["Provider status was unavailable."],
    }).success,
    true,
  );
  assert.equal(
    TeamRoleResultSchema.safeParse({
      role: "analyst",
      findings: [],
      uncertainties: [],
      plan: ["Resolve the incident."],
    }).success,
    false,
  );
  assert.equal(
    TeamRoleResultSchema.safeParse({
      role: "planner",
      plan: ["Review the alert."],
      tools: ["open_incident"],
    }).success,
    false,
  );
});
