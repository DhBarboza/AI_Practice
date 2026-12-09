# Quickstart: Team Mode Validation

**Feature**: [Team Mode specification](./spec.md)  
**Contract**: [Team Mode contract](./contracts/team-mode.md)  
**Data model**: [Team Mode data model](./data-model.md)

## Prerequisites

- Node.js 24 LTS and the repository's installed npm workspace dependencies.
- No live model-provider access is required for automated tests; use injected model and role doubles.
- For the manual `/chat` walkthrough, use an approved local configuration for the existing API and never print or commit credentials.

## Automated Validation

From the OpsPilot project directory:

```sh
npm test
npm run typecheck
npm run web:build
```

Expected results: all tests pass, both TypeScript projects type-check, and the War Room build succeeds.

The team tests should exercise the following observable cases without live provider access:

| Scenario | Expected result |
|---|---|
| Explicit `strategy: "team"` | Production graph selects the team strategy and records the route override. |
| Router selects `team` | Request enters the same team workflow as an explicit override. |
| Role sequence includes analyst, planner, and executor | The blackboard carries earlier findings and plans to subsequent roles. |
| Analyst or planner attempts a mutation | No incident operation is invoked; planner has no tools and analyst remains read-only. |
| Executor requests a guarded incident mutation | Existing approval flow produces pending approval; the operation is not reported as complete. |
| Eighth role dispatch completes | A completion-only decision follows; no ninth role is invoked and incomplete work is stated. |
| Trace contains several handoffs | Each handoff appears once, in order, and “Ver raciocínio” displays its source, destination, and brief. |
| Invalid supervisor or role output | The workflow fails before another dispatch or incident operation. |
| Existing `react`, `plan-and-execute`, and `reflect` routes | Prior route behavior and trace rendering remain intact. |

## Manual API Walkthrough

1. Start the existing API using the project's configured local setup (`npm run http`) and note its configured base URL. Do not expose environment values in terminal output or logs.
2. Send a multi-step incident request to `POST /chat` with `strategy: "team"`.
3. Confirm the response route is `team`, each actual role dispatch has an ordered `handoff` event, and the events appear in “Ver raciocínio”.
4. For a request requiring an incident mutation, confirm the API returns its existing pending-approval response and does not claim the change was completed before approval.
5. Deny the pending approval and verify the incident operation was not executed. Approve a separate test approval only in a safe local environment.
6. Send a request using a non-team route and confirm its prior response and trace behavior are unchanged.

## Acceptance Evidence

The feature is ready for implementation review when the automated validation passes and the scenarios above demonstrate the role boundaries, approval gate, hard eight-handoff limit, and ordered UI trace rendering.
