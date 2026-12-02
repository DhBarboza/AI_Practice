# Research: Persisted Trace and JSON Logs

## Decisions

### Request correlation

- **Decision**: Generate a server-owned, high-entropy request identifier before body parsing. Return the same value in the `POST /chat` response body and `X-Request-Id`, including validation and execution errors.
- **Rationale**: Express middleware runs in request/response order and can populate request/response state before the JSON parser or route handler runs. This also correlates malformed JSON errors that would otherwise bypass the route. The repository already uses `node:crypto` `randomUUID()` for persisted IDs.
- **Alternatives considered**: Accepting a caller-provided ID was rejected because callers could collide with or impersonate another request's correlation identifier. Generating the ID inside the route was rejected because parsing errors occur before the route.

### SQLite request and trace persistence

- **Decision**: Implement request persistence behind a dedicated store interface and a `DatabaseSync`-backed SQLite store, using the existing `OPSPILOT_DB` location. Persist requests and trace events in the explicitly requested tables. Finalize the request outcome and insert all available trace events atomically.
- **Decision**: Store success with status `ok`; use `error` or `timeout` for failures and preserve nullable, provider-reported `promptTokens` without estimating or substituting values.
- **Rationale**: The repository already uses `node:sqlite`, prepared statements, Zod row validation, and `:memory:` tests. Explicit transactions ensure the final status, metrics, and associated trace events are committed together or rolled back together. The Node.js SQLite API exposes prepared statements and explicit transactions; SQLite transactions provide all-or-nothing commit/rollback behavior.
- **Alternatives considered**: A separate database file or new environment variable was rejected because the repository already centralizes persistent data under `OPSPILOT_DB`. Keeping the whole trace as an unstructured column on `requests` was rejected because the feature requires a separate `trace_events` table and ordered event retrieval.

### Trace ordering and validation

- **Decision**: Store a monotonically increasing sequence per request and order retrieval by that sequence. Validate persisted metrics and reconstructed trace events using existing Zod schemas.
- **Rationale**: Timestamps alone cannot order events that occur at the same recorded time. The existing reasoning layer already defines a discriminated `TraceEventSchema`, and the metrics shape is defined by the existing reasoning response schema.
- **Alternatives considered**: Sorting only by timestamp was rejected because it cannot guarantee stable order for equal timestamps. Returning raw SQLite rows was rejected because persisted data is an external boundary and must be validated.

### Metadata-only JSON logging

- **Decision**: Emit one JSON object per observability event through a strict logger contract with an allowlist of metadata fields. Log request lifecycle outcomes and trace event metadata such as node and event type; never pass trace payloads, request bodies, credentials, or raw provider errors to the logger.
- **Rationale**: This produces machine-readable, correlatable logs while minimizing sensitive data exposure. OWASP guidance recommends consistent application logging, careful selection of event data, and exclusion of sensitive information.
- **Alternatives considered**: Serializing whole requests, trace events, or exception objects was rejected because these may contain user content, provider output, or secrets. Ad hoc string interpolation was rejected because it produces inconsistent, hard-to-parse records.

### Trace secret redaction

- **Decision**: Apply a pure, recursively tested redaction helper before persistence. Redact values in known secret-bearing fields and recognizable credential patterns in string values; do not use the logger as a trace-storage mechanism.
- **Rationale**: Trace payloads remain useful for investigation while known credential material is removed at the persistence boundary. Keeping redaction pure supports deterministic edge-case tests.
- **Alternatives considered**: Storing unmodified payloads was rejected because trace data can contain credentials. Removing all trace payloads was rejected because persisted node payloads are an explicit feature requirement.

### Test approach

- **Decision**: Use deterministic fake strategies and in-memory SQLite for integration/store tests; use a temporary file-backed SQLite database for restart durability tests; capture logger output with an injected writer.
- **Rationale**: Existing tests already use `node:test`, deterministic fake strategies, and `:memory:` stores. This avoids live provider access and secrets while exercising the same HTTP and persistence boundaries used in production.
- **Alternatives considered**: Live-provider tests were rejected because they are nondeterministic and would require credentials. Tests that only inspect schemas without executing the HTTP flow were rejected because they would not verify request-ID consistency or persisted retrieval.

## Risks and Constraints

- The Node.js v24.15 documentation identifies `node:sqlite` as release-candidate stability. The project constitution explicitly requires this built-in API, so the feature follows that constraint and should keep database interactions behind the store interface.
- SQLite allows only one simultaneous write transaction per database file. Keep finalization transactions short and avoid holding a transaction while model or tool work is running.
- Trace payloads can contain operational or user content. The new lookup endpoint must remain within the deployment's existing access boundary; a random request ID reduces guessability but does not replace authorization.
- No retention or pruning policy was requested. Persisted request and trace volume can grow over time; lifecycle/retention policy is outside this feature.

## References

- [Node.js v24 SQLite API](https://nodejs.org/docs/latest-v24.x/api/sqlite.html) — `DatabaseSync`, prepared statements, and SQLite usage.
- [Express 5 middleware guide](https://expressjs.com/en/guide/using-middleware.html) — middleware execution in the request/response cycle.
- [SQLite transaction documentation](https://www.sqlite.org/lang_transaction.html) — explicit transactions, commit/rollback, and write concurrency.
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) — consistent event logging and careful selection of logged data.
- Existing project patterns: [HTTP server](../../src/http/server.ts), [SQLite operations store](../../src/store/sqlite-ops-store.ts), [conversation SQLite store](../../src/store/sqlite-conversation-store.ts), and [trace schemas](../../src/agents/types.ts).
