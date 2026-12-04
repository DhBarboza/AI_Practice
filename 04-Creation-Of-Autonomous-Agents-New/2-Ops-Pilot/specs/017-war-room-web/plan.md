# Implementation Plan: OpsPilot War Room Web

**Branch**: `017-war-room-web` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/017-war-room-web/spec.md`

## Summary

Create a Vite, React, and TypeScript war room under `web/`, deployed at `/opspilot/`, that chats with the existing OpsPilot API, renders the ordered typed trace on demand, and displays pending HTTP 202 approvals as explicit approve/deny cards. Extend the Express API with a persisted approval-intent lifecycle for mutating operational tools, a single-use decision operation, and an exact-origin CORS policy. Keep the existing Express/SQLite/LangGraph architecture, validate external data with Zod, and follow the design guidance in `.github/instructions/design.instructions.md`.

## Technical Context

**Language/Version**: Node.js 24 LTS; TypeScript ESM, `strict: true`; React 19; Vite 8

**Primary Dependencies**: Existing Express 5, Zod 4, LangGraph 1, and SQLite via `node:sqlite`; add React, React DOM, Vite, and the React Vite plugin in the `web` npm workspace; add Express CORS middleware and its types. Versions must remain compatible with Node.js 24.

**Storage**: Existing `OPSPILOT_DB` SQLite database. Store approval intent, decision, and action result alongside operational records, using the existing `node:sqlite` `DatabaseSync` boundary.

**Testing**: `node:test` through `tsx` for backend and frontend domain/API logic; deterministic Express integration tests for CORS, chat, approval, and SQLite single-use behavior; frontend production build and browser validation at `/opspilot/`. Run `npm run typecheck` and `npm test`.

**Target Platform**: Existing Node.js API and a separately served static web application. Browser deployment is mounted at `/opspilot/`; the API can be hosted at a separately configured origin.

**Project Type**: Full-stack web application: existing layered TypeScript API plus a Vite React client in `web/`.

**Performance Goals**: Do not add a measurable latency target. Bound no request semantics differently from the existing API; approval creation and decision must use indexed, identifier-bounded SQLite operations and must not invoke a model during decision submission.

**Constraints**:
- Existing `/chat` requires `userId` and `message`, accepts optional `conversationId`, and returns `answer`, `trace`, `metrics`, and `conversationId` on HTTP 200.
- A web-generated stable `userId` is a client identifier, not authentication. Continue to rely on the deployment's existing API access boundary; CORS is not authorization and must not be presented as such.
- The client must validate request/response data and persisted settings; never log messages, traces, API URLs, credentials, or raw provider errors.
- CORS must use an explicit configured origin allow-list, allow only required methods/headers, handle preflight, and avoid wildcard origins and credentials.
- Any operational tool that mutates persisted operational state must first create a pending approval intent and must not execute that action before approval. Limit one pending mutation to a chat request; further mutation attempts in that request do not execute.
- An approval decision and its operation result must be persisted and idempotent. A repeated identical decision returns the existing result; a conflicting decision cannot execute the action.
- Use `node:sqlite` as required by the constitution. Do not introduce a non-Node SQLite adapter for graph checkpointing.
- Follow `web/**` design instructions, including the spacing scale, empty/error/loading states, light/dark themes, semantic UI, keyboard support, and reduced motion.

**Scale/Scope**: One web application and one approval lifecycle for existing mutating operational tools, initially `open_incident` and `resolve_incident`; no authentication system, operational dashboard, streaming chat, or restoration of prior browser transcripts.

## Constitution Check

**Pre-design gate: PASS with deployment-boundary constraint**

- **Boundary Security**: Zod validates API inputs/outputs, approval intents, decisions, persisted rows, and browser responses. CORS is an origin policy only; approval routes are safe only when the API remains within the deployment's existing access boundary.
- **Predictable Domain**: Keep approval policy and decision rules in a service; use a store interface for the SQLite transaction; keep browser HTTP/local settings effects behind the API-client/settings boundary.
- **Layered Architecture**: Keep domain validation in services/models, persistence in stores, API translation in the HTTP controller, and visual behavior in `web/`.
- **Verifiable Quality**: Add deterministic Node tests, HTTP/SQLite integration tests, and browser/build validation; run the repository-required typecheck and test suite.
- **Versioned Specifications**: Keep feature design artifacts under `specs/017-war-room-web/`.

No constitutional exception is required. Deployments must not expose approval operations to untrusted callers merely because an origin passed a CORS check.

## Phase 0: Research

Research and implementation choices are recorded in [research.md](./research.md). In summary:

- Use Vite's public `base` path for `/opspilot/` and static hosting with a history fallback.
- Use a separate npm workspace for the web app, with strict TypeScript and the repository's existing Node test convention for pure logic.
- Gate writes at the shared operational tool boundary and persist only a validated action intent. Do not use an in-memory graph pause or a third-party SQLite checkpoint adapter; the approval decision executes the persisted allow-listed intent and does not resume a model run.
- Add exact-origin CORS configuration to Express. CORS is not an access-control mechanism.

## Phase 1: Design & Contracts

### Data and service design

- Add an approval entity with opaque ID, originating request and conversation IDs, allow-listed operation and validated arguments, safe human-readable summary, status, timestamps, and nullable persisted result.
- Keep the initial set of approval-gated operations limited to `open_incident` and `resolve_incident`. Read-only operations continue normally; `forget_preference` is a personal-memory action, not an operational-state mutation in this scope.
- An API-facing approval service validates the decision and delegates to the operational store. The SQLite store atomically checks pending status, applies the allowed operation at most once, records the terminal decision/result, and rejects conflicting decisions.
- During `/chat`, an injected approval-intent callback validates and stages at most one mutating tool proposal for the request. After the graph completes successfully, the HTTP boundary persists that intent before returning 202; if graph execution fails, no inaccessible pending approval is left behind. The tool returns a non-success pending marker without applying side effects.
- The 202 response carries `requestId`, `conversationId`, the approval ID and display summary, and the typed trace/metrics needed by the client. It is not represented as a completed assistant answer.
- Finalize and persist the original request as `pending_approval` with HTTP status 202, the trace and metrics observed for the run, and completion time. Treat `pending_approval` as a non-error terminal HTTP outcome in request statistics; continue to classify only `error` and `timeout` as errors.
- Keep decision submission independent of model generation. Return the resulting operation status to the client; do not claim that a denied or failed action succeeded.

### Web application design

- Add a `web/` npm workspace containing Vite, React, TypeScript, app styles, tests, and its own frontend modules.
- Configure Vite `base: "/opspilot/"`; serve production assets at that path and configure the static host to fall back to the app entry point for direct navigation and refresh.
- Provide an accessible chat transcript and composer, pending-approval cards with explicit approve/deny controls, and a “Ver raciocínio” disclosure that renders supported typed events in order.
- Keep the API base URL and a generated browser-scoped `userId` in local browser settings; validate and normalize them, and prompt for the API URL before requests when it is not configured.
- Use semantic color and spacing tokens, light and dark themes, responsive layout, visible keyboard focus, and reduced-motion behavior per `.github/instructions/design.instructions.md`.
- Validate every API request/response with strict frontend Zod schemas. Render unknown trace variants as a safe type-labelled fallback instead of crashing.

### CORS and HTTP design

- Parse a comma-separated `OPSPILOT_CORS_ORIGINS` configuration as exact HTTP(S) origins; reject wildcard entries, paths, credentials, and malformed values.
- Apply CORS before JSON parsing/routes. Allow only `POST` and `OPTIONS` for the cross-origin chat and approval flow, allow `Content-Type`, omit credentials, and answer allowed preflight requests with the matching origin and `Vary: Origin`.
- Use `POST /approvals/:approvalId` with a strict `{ "decision": "approve" | "deny" }` body. Return the approval identifier, resulting state, and an action result only when approved. A repeated same decision is idempotent; a conflicting terminal decision returns a sanitized conflict.

### Constitution Check

**Post-design gate: PASS with deployment-boundary constraint**

- Uses the constitution-required Node SQLite API and existing database configuration.
- Uses Zod at HTTP, storage, and browser API boundaries; the approval service owns decision semantics and does not directly expose SQLite.
- Keeps the feature layers separate and tests pure logic and side effects independently.
- CORS is narrowly configured and explicitly not treated as authorization. The hosting environment must retain the existing trusted-access boundary.
- No dependencies or behavior are planned that violate an existing constitution principle.

## Project Structure

### Documentation (this feature)

```text
specs/017-war-room-web/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── chat-approval-api.md
    └── war-room-ui.md
```

### Source Code (repository root)

```text
package.json                         # npm workspace and root scripts
package-lock.json                    # locked API and web dependencies
src/
├── agents/
│   ├── index.ts                     # inject approval handling into API strategy registry
│   ├── production-graph.ts          # return pending approval outcome to HTTP boundary
│   ├── react.ts                     # pass request-scoped approval context to tools
│   ├── plan-and-execute.ts          # gate mutating plan executor tools
│   └── tools.ts                     # persist write intent instead of executing it
├── http/
│   ├── server.ts                    # exact-origin CORS, 202 response, decision route
│   └── server.test.ts               # chat, CORS/preflight, and decision HTTP tests
├── services/
│   ├── approval-service.ts          # validated approve/deny domain behavior
│   └── approval-service.test.ts     # policy, replay, and conflict tests
└── store/
    ├── approval-store.ts            # approval persistence interface and schemas
    ├── sqlite-ops-store.ts          # approval table and atomic decision/action transaction
    └── sqlite-ops-store.test.ts     # persistence and single-execution tests
web/
├── index.html
├── package.json                    # React/Vite workspace dependencies and scripts
├── vite.config.ts                  # base path /opspilot/
├── tsconfig.json                   # strict browser TypeScript configuration
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── api/
    │   ├── client.ts               # validated chat and approval requests
    │   └── schemas.ts              # browser-safe request/response/trace schemas
    ├── components/
    │   ├── Chat.tsx
    │   ├── TraceDisclosure.tsx
    │   ├── ApprovalCard.tsx
    │   └── SettingsDialog.tsx
    ├── state/
    │   └── chat-state.ts           # pure chat and approval state transitions
    ├── styles/
    │   └── app.css                 # semantic tokens, themes, responsive styles
    └── *.test.ts                   # Node tests for client schemas/state transitions
```

**Structure Decision**: Keep the existing server as the API project and add a single `web/` npm workspace. This preserves current server entry points and layers while providing an isolated Vite root that builds static assets to a subpath. No separate frontend framework server or second API is introduced.

## Complexity Tracking

No constitution violations or extra project layers are planned. The additional approval store/service and web workspace are directly required by the specified approval and interface behaviors.
