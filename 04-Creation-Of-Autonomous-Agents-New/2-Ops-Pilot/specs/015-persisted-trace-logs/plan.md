# Implementation Plan: Persisted Trace and JSON Logs

**Branch**: `015-persisted-trace-logs` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/015-persisted-trace-logs/spec.md`

## Summary

Give each `POST /chat` a server-generated request ID before request parsing, return it in the response body and `X-Request-Id`, and persist the request outcome, existing chat metrics, and ordered sanitized trace in SQLite. Add `GET /requests/:id` for retrieval and a metadata-only JSON event logger. Use a request-store interface and SQLite implementation, sharing the existing `OPSPILOT_DB` file; keep HTTP behavior and persistence testable with in-memory stores and deterministic strategies.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS (repository runtime verified as v24.15.0), `strict: true`

**Primary Dependencies**: Express 5.1, Zod 4, Node.js `node:sqlite` `DatabaseSync`; no new runtime dependencies

**Storage**: SQLite at the existing `OPSPILOT_DB` path (default `./data/opspilot.db`); isolated `:memory:` databases in tests

**Testing**: `node:test` via `tsx`; targeted HTTP, store, logger, and redaction tests; required `npm run typecheck` and `npm test`

**Target Platform**: Node.js server on the project's supported Linux development/deployment environments

**Project Type**: Layered TypeScript web service

**Performance Goals**: No new latency or throughput SLO is specified. Request lookup is by primary key and trace retrieval is ordered by a per-request sequence; synchronous SQLite work must remain bounded to request metadata and the request's trace.

**Constraints**:
- Preserve the current chat response fields and error status behavior while adding the request ID.
- Generate the ID at the HTTP boundary before JSON parsing so malformed and invalid requests can also be correlated.
- Keep request body, trace payloads, credentials, and raw provider errors out of event logs.
- Persist trace payloads only after redacting sensitive values; retain the ordered trace data required by the feature.
- Use prepared statements, validate external and persisted data with Zod, and isolate SQLite access behind a store interface.
- No request-retention policy or new authentication mechanism was specified; keep the existing deployment access boundary and make IDs unguessable.

**Scale/Scope**: One durable request record per handled `POST /chat`, with zero or more ordered node events; one lookup route; JSON metadata logs for request lifecycle and trace events. No changes to CLI or agent behavior beyond exposing the existing chat result and trace.

## Constitution Check

**Pre-design gate: PASS**

- **Boundary Security**: IDs, request/response data, SQLite rows, and trace events are validated at their boundaries; logs use metadata-only fields and persisted trace payloads are redacted.
- **Predictable Domain**: Keep request lifecycle/store I/O at the service and HTTP boundaries; isolate database effects behind the store interface.
- **Layered Architecture**: Keep the HTTP controller in `src/http/server.ts`, request persistence behind `src/store/`, and log/redaction concerns in `src/obs/`.
- **Verifiable Quality**: Add focused `node:test` coverage via `tsx`; run typecheck and the test suite.
- **Versioned Specifications**: Keep this plan and all design artifacts under `specs/015-persisted-trace-logs/`.

No constitutional exception is required.

## Design Decisions

- Add a `RequestStore` interface and a `SqliteRequestStore` implementation. The production composition passes the store to the HTTP application; tests inject an in-memory instance. The SQLite store uses the existing `OPSPILOT_DB` path so request and operational persistence remain in the configured database file without adding configuration.
- Generate an opaque `req-`-prefixed UUID in middleware before `express.json()`. Set `X-Request-Id` immediately and add the same identifier to every `/chat` success or error body. Do not accept a client-supplied ID as the server's correlation ID.
- Create the request row in an `in_progress` state before validation. Finalize it with HTTP outcome, available metrics, and any available trace. Use `ok` only for successful HTTP 200 responses; use `error` or `timeout` for the actual failure outcome. Keep a request interrupted by process failure in the in-progress state rather than treating it as successful.
- Persist successful request metadata as `id`, `userId`, selected `route`, `modelUsed`, nullable real `promptTokens`, `latencyMs`, full chat metrics, and `status: "ok"`.
- Store trace events in `trace_events` with an explicit per-request sequence. Use sequence, not timestamps, as the stable ordering key; timestamps can be equal.
- Persist metrics as validated JSON and trace events as validated, redacted structured JSON. Keep the existing trace event shape at the API boundary.
- Finalize a request and insert its trace events in one SQLite transaction. If a failure provides a trace (for example, model unavailability), persist that sanitized trace; do not fabricate metrics or a successful result for errors or timeouts.
- Implement `GET /requests/:id` as a read through the store. Return the request record and trace array in sequence order; an unknown ID returns not found.
- Use a strict metadata-only event shape in `src/obs/logger.ts`. Emit a single serialized JSON object per event, including lifecycle events and trace-event metadata (node and event type) but never their payloads. Emit error categories, not raw errors.
- Keep secret redaction as a pure helper so it can be tested independently and applied before trace persistence. Do not add a new authentication model; the request ID is a high-entropy lookup key, while deployment access remains the existing boundary.

## Project Structure

### Documentation (this feature)

```text
specs/015-persisted-trace-logs/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── request-observability.md
```

### Source Code (repository root)

```text
src/
├── http/
│   ├── server.ts                         # Add request-ID middleware and GET route
│   └── server.test.ts                    # Extend deterministic HTTP integration tests
├── obs/
│   ├── logger.ts                         # New metadata-only JSON event logger
│   ├── logger.test.ts
│   ├── trace-redaction.ts                # New pure trace redaction helper
│   └── trace-redaction.test.ts
└── store/
    ├── request-store.ts                  # New request/trace schemas and interface
    ├── sqlite-request-store.ts           # New SQLite persistence implementation
    └── sqlite-request-store.test.ts
```

**Structure Decision**: Extend the existing single TypeScript service structure. Preserve the existing HTTP controller and SQLite store patterns; add only the request-specific store and observability modules required by the feature.

## Post-Design Constitution Check

**Gate: PASS**

- External HTTP and database data remain Zod-validated; untrusted request IDs are not accepted as authoritative identifiers.
- Database operations stay behind `RequestStore`; SQLite writes use prepared statements and atomic finalization.
- Logs exclude payloads and raw error content; trace redaction occurs before persistence.
- New behavior is covered by deterministic unit and integration tests using `:memory:` where appropriate.
- The design introduces no new package dependency, service layer exception, or unversioned design artifact.
