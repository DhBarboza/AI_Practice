import assert from "node:assert/strict";
import test from "node:test";
import { createInitialTeamBlackboard } from "./types.js";
import type { TeamRoleResult } from "./types.js";
import { createTeamGraph } from "./team-graph.js";
import type { TeamRoleExecution, TeamRoleRunners } from "./roles.js";

function execution(result: TeamRoleResult): TeamRoleExecution {
  return { result, trace: [], llmCalls: 0 };
}

test("coordinates roles over the accumulated blackboard and emits ordered handoffs", async () => {
  const dispatches: Array<"analyst" | "planner" | "executor" | "finish"> = [
    "analyst",
    "planner",
    "executor",
    "finish",
  ];
  const observed: string[] = [];
  const runners: TeamRoleRunners = {
    async supervisor() {
      const next = dispatches.shift();
      assert.ok(next);
      return {
        next,
        brief:
          next === "finish"
            ? "The team completed its work."
            : `Work for ${next}.`,
      };
    },
    async analyst({ blackboard }) {
      observed.push(`analyst:${blackboard.handoffCount}`);
      return execution({
        role: "analyst",
        findings: ["Three alerts are firing."],
        uncertainties: ["Provider status is unknown."],
      });
    },
    async planner({ blackboard }) {
      assert.deepEqual(blackboard.findings, ["Three alerts are firing."]);
      observed.push(`planner:${blackboard.handoffCount}`);
      return execution({
        role: "planner",
        plan: ["Review the relevant incident."],
      });
    },
    async executor({ blackboard }) {
      assert.deepEqual(blackboard.plan, ["Review the relevant incident."]);
      observed.push(`executor:${blackboard.handoffCount}`);
      return execution({
        role: "executor",
        summary: "No mutation was required.",
        outcomes: [],
      });
    },
  };

  const result = await createTeamGraph(runners).invoke(
    createInitialTeamBlackboard("Investigate the active incident."),
  );

  assert.deepEqual(observed, ["analyst:1", "planner:2", "executor:3"]);
  assert.equal(result.answer, "The team completed its work.");
  assert.deepEqual(
    result.trace.filter((event) => event.type === "handoff"),
    [
      {
        node: "team-supervisor",
        type: "handoff",
        source: "supervisor",
        destination: "analyst",
        brief: "Work for analyst.",
      },
      {
        node: "team-supervisor",
        type: "handoff",
        source: "supervisor",
        destination: "planner",
        brief: "Work for planner.",
      },
      {
        node: "team-supervisor",
        type: "handoff",
        source: "supervisor",
        destination: "executor",
        brief: "Work for executor.",
      },
    ],
  );
  assert.deepEqual(result.blackboard.findings, ["Three alerts are firing."]);
  assert.deepEqual(result.blackboard.uncertainties, ["Provider status is unknown."]);
  assert.equal(result.blackboard.status, "finished");
});

test("finishes without dispatching a role when the supervisor decides it is done", async () => {
  let roleCalls = 0;
  const runners: TeamRoleRunners = {
    async supervisor() {
      return { next: "finish", brief: "The request is complete." };
    },
    async analyst() {
      roleCalls += 1;
      return execution({ role: "analyst", findings: [], uncertainties: [] });
    },
    async planner() {
      roleCalls += 1;
      return execution({ role: "planner", plan: [] });
    },
    async executor() {
      roleCalls += 1;
      return execution({ role: "executor", summary: "No action.", outcomes: [] });
    },
  };

  const result = await createTeamGraph(runners).invoke(
    createInitialTeamBlackboard("Answer the question."),
  );

  assert.equal(roleCalls, 0);
  assert.equal(result.blackboard.handoffCount, 0);
  assert.equal(result.trace.some((event) => event.type === "handoff"), false);
  assert.equal(result.answer, "The request is complete.");
});

test("never dispatches a ninth role and returns a partial result at the cap", async () => {
  let analystCalls = 0;
  let supervisorCalls = 0;
  const runners: TeamRoleRunners = {
    async supervisor({ handoffCount }) {
      supervisorCalls += 1;
      return handoffCount === 8
        ? { next: "finish", brief: "Further verification remains." }
        : { next: "analyst", brief: "Gather another factual observation." };
    },
    async analyst() {
      analystCalls += 1;
      return execution({
        role: "analyst",
        findings: [`Observation ${analystCalls}.`],
        uncertainties: [],
      });
    },
    async planner() {
      throw new Error("Planner must not run.");
    },
    async executor() {
      throw new Error("Executor must not run.");
    },
  };

  const result = await createTeamGraph(runners).invoke(
    createInitialTeamBlackboard("Investigate fully."),
  );

  assert.equal(analystCalls, 8);
  assert.equal(supervisorCalls, 9);
  assert.equal(result.blackboard.handoffCount, 8);
  assert.equal(result.trace.filter((event) => event.type === "handoff").length, 8);
  assert.equal(result.blackboard.status, "partial");
  assert.match(result.answer, /partial/i);
});
