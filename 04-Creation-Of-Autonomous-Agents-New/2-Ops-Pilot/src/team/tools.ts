import { createOpsTools } from "../agents/tools.js";
import type { ToolCallLimiter } from "../agents/tools.js";
import type { ApprovalContext } from "../agents/types.js";
import type { OpsStore } from "../agents/store.js";

export function createTeamRoleTools(
  store: OpsStore,
  approvalContext?: ApprovalContext,
  doFetch: typeof fetch = fetch,
  allowToolCall?: ToolCallLimiter,
) {
  const operationalTools = createOpsTools(
    store,
    allowToolCall,
    doFetch,
    approvalContext,
  );
  const toolsByName = new Map(
    operationalTools.map((operationalTool) => [
      operationalTool.name,
      operationalTool,
    ]),
  );
  const requireTool = (name: (typeof operationalTools)[number]["name"]) => {
    const operationalTool = toolsByName.get(name);
    if (!operationalTool) {
      throw new Error(`Operational tool "${name}" is not available.`);
    }
    return operationalTool;
  };

  return {
    analyst: [
      requireTool("list_alerts"),
      requireTool("list_incidents"),
      requireTool("consultar_runbook"),
      requireTool("check_provider_status"),
    ],
    planner: [],
    executor: [
      requireTool("list_incidents"),
      ...(approvalContext
        ? [requireTool("open_incident"), requireTool("resolve_incident")]
        : []),
    ],
  } as const;
}

export type TeamRoleTools = ReturnType<typeof createTeamRoleTools>;
