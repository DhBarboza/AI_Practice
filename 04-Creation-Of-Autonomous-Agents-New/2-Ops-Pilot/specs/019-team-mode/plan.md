# Implementation Plan: Bounded Team Incident Workflow

**Branch**: `019-team-mode` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/019-team-mode/spec.md`

## Summary

Add a bounded team execution strategy under `src/team/` and expose it as the `team` route through the existing production graph and `/chat` contract. A LangGraph team workflow keeps request-scoped findings, plan, operation outcomes, and handoff count in a validated blackboard. A structured supervisor dispatches an analyst, planner, or executor; the roles receive separately allowlisted capabilities. The executor reuses existing incident tools and approval callbacks. Each dispatch adds a typed `handoff` event to the existing trace, which the War Room renders in “Ver raciocínio”.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, `strict: true`

**Primary Dependencies**: `@langchain/langgraph`, `@langchain/core`, `@langchain/openai`, Zod, Express, React and the existing Vite web workspace.

**Storage**: No new persistence. The blackboard and handoff counter live for one graph invocation. Existing `RequestStore` may persist route and trace through its current request-record interface.

**Testing**: `node:test` through `tsx`; deterministic tests with injected route classifiers, strategies, and model/role doubles. Run `npm test`, `npm run typecheck`, and `npm run web:build`.

**Target Platform**: Linux server / Node.js runtime and the existing browser-based War Room.

**Project Type**: Autonomous-agent HTTP service with a web client.

**Performance Goals**: At most eight role dispatches per request. No new latency target is specified; the existing model and tool budgets remain in force.

**Constraints**:
- Preserve the existing `ReasoningStrategy`, `ChatResponse`, approval, request-trace, and logging boundaries.
- The supervisor decision has `next` and non-empty `brief` fields; `next` is a role or `finish`.
- Analyst access is read-only, including incident-history queries; the planner receives no tools; only the executor may invoke incident mutations.
- The eighth dispatch is a hard boundary. Completion may be selected after it, but a ninth role is never invoked.
- Add `team` to the relevant server, trace, request-record, logging, and web route schemas.
- Do not add a dependency, database migration, endpoint, or secret.

**Scale/Scope**: One team workflow per `/chat` request; three fixed roles; up to eight role handoffs. The change extends existing routing and typed trace display without changing non-team routes.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle or constraint | Status | Plan alignment |
|---|---|---|
| **Boundary Security** | PASS | Validate supervisor decisions, role results, blackboard state, and trace events with Zod. Restrict each role's tools by allowlist and keep logs metadata-only. |
| **Predictable Domain** | PASS | Keep handoff counting and role transitions explicit; isolate model and tool effects in graph nodes and existing service/tool boundaries. |
| **Layered Architecture** | PASS | Keep team state and workflow in `src/team/`; integrate through the existing production graph and HTTP controller; reuse store and approval interfaces. |
| **Verifiable Quality** | PASS | Add deterministic `node:test` coverage for routing, role capability boundaries, approval behavior, the eight-handoff limit, and trace rendering; run project test and type checks. |
| **Versioned Specifications** | PASS | Keep the plan and all design artifacts under `specs/019-team-mode/`. |
| **Node.js, TypeScript, LangGraph and SQLite constraints** | PASS | Use the installed TypeScript/LangGraph stack; retain SQLite-backed request and incident stores without adding persistence or changing the database schema. |
| **Secrets and privacy** | PASS | Reuse existing trace redaction and metadata-only logging; do not persist or log the blackboard or handoff brief outside the existing protected trace path. |

**Gate result**: PASS. No constitutional exception is required.

## Project Structure

### Documentation (this feature)

```text
specs/019-team-mode/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── tasks.md
└── contracts/
    └── team-mode.md
```

### Source Code Layout

```text
src/
├── team/
│   ├── types.ts                 # Team decision, blackboard, role result, and trace schemas
│   ├── types.test.ts            # Team schema boundaries and handoff counter validation
│   ├── roles.ts                 # Structured supervisor and three role runners
│   ├── tools.ts                 # Read-only analyst and incident-only executor tool allowlists
│   ├── team-graph.ts            # Bounded supervisor/role workflow and ReasoningStrategy adapter
│   ├── team-graph.test.ts       # State transitions, route, and handoff cap
│   └── tools.test.ts            # Tool allowlists and approval behavior
├── agents/
│   ├── index.ts                 # Register team strategy with the existing agent registry
│   ├── types.ts                 # Add team route and handoff to shared trace schemas
│   ├── types.test.ts            # Route and handoff event validation
│   ├── production-graph.ts      # Register/select team strategy and route
│   ├── tools.ts                 # Reusable existing incident tool implementations
│   └── production-graph.test.ts # Team route and outer-graph integration coverage
├── http/
│   ├── server.ts                # Accept team route and preserve request completion behavior
│   └── server.test.ts           # HTTP override and pending-approval coverage
├── obs/
│   ├── logger.ts                # Accept team as route metadata
│   └── logger.test.ts           # Validate team route metadata

web/src/
├── api/
│   ├── schemas.ts               # Accept team strategy and handoff trace events
│   └── schemas.test.ts          # Validate team route and handoff payloads
└── components/
    └── TraceDisclosure.test.ts  # Verify handoff fields render in order
```

**Structure Decision**: Implement the workflow in the requested `src/team/` boundary and expose it as a `ReasoningStrategy`. Keep HTTP, shared route/trace schemas, request logging, and web trace parsing in their existing layers. Reuse existing incident tool implementations through role-specific allowlists rather than duplicating side effects. The current trace disclosure renders typed event fields generically, so only schema support and focused rendering tests are expected unless implementation reveals a display gap.

## Design Decisions

1. **Team integration**: Implement a LangGraph workflow in `src/team/` and adapt it to the existing `ReasoningStrategy` interface. Register it in the production graph so explicit overrides and automatic routing share the same execution path.
2. **Supervisor and blackboard**: Keep one request-scoped blackboard in graph state. Call the existing model factory's `.withStructuredOutput(TeamSupervisorDecisionSchema)` for the supervisor's `next`/`brief` decision; validate every decision and role result. Append findings and outcomes rather than replacing earlier work. `finish` uses `brief` as the user-facing completion summary.
3. **Role capability boundaries**: Give the analyst read-only alert, incident-history, runbook, and provider-status tools, the planner no tools, and the executor an explicit incident-tool allowlist. Reuse the current tool handlers and `ApprovalContext`; if approval context is unavailable, do not expose incident mutations to the executor.
4. **Handoff ceiling**: Increment the counter exactly when a role is dispatched. After the eighth dispatch, constrain the supervisor to `finish`; this completion decision is not a handoff. Never reset the count when dispatching a role again.
5. **Trace and UI**: Add a strict `handoff` event to the shared server trace union and web schema. Attribute it to the team supervisor and include source, destination, and brief. Preserve existing event order and redaction; keep the disclosure's semantic list and generic typed-field rendering.
6. **Route surfaces**: Extend the shared route decision, HTTP override validation, request completion route, logger metadata, and web request/trace schemas. Request-record validation derives its route from the shared route schema, so no request-store implementation change or database migration is needed.
7. **Failure behavior**: Invalid structured output or invalid role/blackboard data must stop the workflow before a dispatch or operation. Do not fall back to executing an incident operation or fabricate a successful final result.

## Constitution Re-check (post-design)

**Gate result**: PASS. The design keeps external data validation at the HTTP and agent boundaries, isolates operational side effects in the existing tool and approval services, adds no persistence, and specifies deterministic tests for all new logic paths. No constitutional exception is required.

## Complexity Tracking

No constitution violations or additional projects are introduced.
