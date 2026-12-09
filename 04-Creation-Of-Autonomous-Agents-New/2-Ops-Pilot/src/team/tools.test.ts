import assert from "node:assert/strict";
import test from "node:test";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { createTeamRoleTools } from "./tools.js";

test("role tools enforce read-only analyst, tool-free planner, and guarded executor", async (t) => {
  const store = new SqliteOpsStore(":memory:");
  t.after(() => store.close());
  const withoutApproval = createTeamRoleTools(store);

  assert.deepEqual(
    withoutApproval.analyst.map(({ name }) => name),
    [
      "list_alerts",
      "list_incidents",
      "consultar_runbook",
      "check_provider_status",
    ],
  );
  assert.deepEqual(withoutApproval.planner, []);
  assert.deepEqual(
    withoutApproval.executor.map(({ name }) => name),
    ["list_incidents"],
  );

  const withApproval = createTeamRoleTools(store, {
    requestId: "req-team",
    conversationId: "conv-team",
    async recordIntent() {
      return {
        kind: "pending",
        approvalId: "approval-team",
        summary: "Incident change requires approval.",
      };
    },
  });
  assert.deepEqual(
    withApproval.executor.map(({ name }) => name),
    ["list_incidents", "open_incident", "resolve_incident"],
  );
  assert.deepEqual(store.listIncidents(), []);
});
