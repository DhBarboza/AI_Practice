# Feature Specification: Persisted Trace and JSON Logs

**Feature Branch**: `Not specified`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Trace persistido + logs JSON:
- /chat: requestId no corpo e no header X-Request-Id.
- SQLite: requests (métricas) e trace_events (node, payloads).
- src/obs/logger.ts: 1 linha JSON por evento, só metadados.
- GET /requests/:id: registro + trace ordenado."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Correlate and inspect a chat request (Priority: P1)

As an OpsPilot client or on-call operator, I want every chat request to have a consistent identifier and its result and execution trace to remain available, so that I can investigate a response after it has completed.

**Why this priority**: Correlation and durable trace retrieval are the core value of this observability feature.

**Independent Test**: Submit a valid chat request through a deterministic strategy, verify the response body and `X-Request-Id` header contain the same identifier, then retrieve that request and verify its metrics and ordered trace.

**Acceptance Scenarios**:

1. **Given** a chat request, **When** it is handled, **Then** the response body contains a `requestId` and the `X-Request-Id` response header contains the same value.
2. **Given** a completed chat request, **When** an operator retrieves it by its identifier, **Then** the response contains its persisted request record, metrics, and trace events in execution order.
3. **Given** a chat request whose execution fails after it has been assigned an identifier, **When** an operator retrieves it, **Then** the request outcome is available without a fabricated successful answer.

### User Story 2 - Review request activity safely (Priority: P2)

As an operator reviewing service activity, I want each application event to be recorded as a searchable, structured log entry without copying request or trace content into the logs, so that I can diagnose behavior while minimizing exposure of sensitive information.

**Why this priority**: Structured metadata makes operations easier to inspect while keeping logs from duplicating potentially sensitive payloads.

**Independent Test**: Exercise representative request lifecycle events, parse each emitted log line as one JSON object, and verify that it contains event metadata but no request text, trace payload, credential, or raw provider error.

**Acceptance Scenarios**:

1. **Given** an application event associated with a chat request, **When** it is logged, **Then** exactly one JSON object is emitted on one line and includes event metadata and the request identifier when available.
2. **Given** a request or trace payload containing sensitive values, **When** its event is logged, **Then** the log contains metadata only and does not contain the payload or sensitive values.

### User Story 3 - Retrieve trace data consistently (Priority: P2)

As an operator investigating a request, I want its persisted node events and associated payloads to be returned in their original order, so that I can follow how the request was processed.

**Why this priority**: An ordered trace is necessary to reconstruct the sequence of work and interpret node payloads.

**Independent Test**: Persist multiple node events for one request, restart the application, retrieve the request, and verify that every event and payload is present in the original order.

**Acceptance Scenarios**:

1. **Given** multiple trace events for a request, **When** the request is retrieved, **Then** the events are returned in the order they occurred, including when event timestamps are equal.
2. **Given** an identifier for which no request exists, **When** it is retrieved, **Then** the endpoint returns a not-found response and does not return another request's data.

### Edge Cases

- A chat request fails before metrics or trace events are produced; its request record identifies the outcome and leaves unavailable metrics absent or null.
- A request has no trace events; retrieval still returns its request record and an empty trace.
- Multiple events have identical timestamps; their original insertion order is preserved.
- An unknown request identifier returns not found without disclosing whether nearby identifiers exist.
- Trace payloads contain credential-like values or other secrets; those values are redacted before persistence or retrieval.
- Log events do not have a chat request identifier; they remain valid structured log entries with available metadata only.
- An interrupted process must not expose a partially written request as a completed successful request.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST assign a unique `requestId` to each request handled by `POST /chat`.
- **FR-002**: The system MUST include the assigned `requestId` in the chat response body and the `X-Request-Id` response header, with identical values.
- **FR-003**: The system MUST persist each handled chat request and its available metrics in a SQLite table named `requests`, including enough information to identify its outcome and retrieve it by `requestId`.
- **FR-004**: The system MUST persist each request's node trace events and their payloads in a SQLite table named `trace_events`, associated with the corresponding request.
- **FR-005**: The system MUST preserve request records, metrics, and trace events across application restarts.
- **FR-006**: The system MUST expose `GET /requests/:id`, returning the matching persisted request record, its available metrics, and its trace events in execution order.
- **FR-007**: The system MUST return a not-found response when `GET /requests/:id` refers to an unknown request, and MUST NOT return data belonging to another request.
- **FR-008**: The system MUST return trace payloads as structured data while redacting credentials and secret values; payloads MUST NOT be copied into application logs.
- **FR-009**: The system MUST provide the event logger at `src/obs/logger.ts`. It MUST emit one JSON object per event on a single line and include available event metadata, such as event type and request identifier.
- **FR-010**: Application logs MUST contain metadata only. They MUST NOT contain request or trace payload contents, credentials, secrets, or raw provider error content.
- **FR-011**: Request and trace persistence MUST preserve the order of trace events, including deterministic insertion order for events with equal timestamps.
- **FR-012**: The system MUST represent incomplete or failed requests accurately and MUST NOT fabricate successful metrics, answers, or completion status when execution fails.
- **FR-013**: Tests MUST verify request-ID consistency, durable metrics and trace retrieval, event ordering, unknown-request behavior, metadata-only JSON logging, and secret redaction without requiring live model-provider access.
- **FR-014**: A successful request record MUST persist its identifier, `userId`, selected `route`, `modelUsed`, nullable real `promptTokens`, `latencyMs`, full available metrics, and status `ok`. Failed and incomplete records MUST retain their actual outcome and MUST NOT be marked `ok`.
- **FR-015**: For a successful response, the system MUST emit a metadata-only completion log containing `requestId`, node `resposta`, type `done`, selected `route`, and the real `promptTokens` value as `tokens`; an unavailable token count MUST remain null.
- **FR-016**: Each persisted trace event MUST retain its request identifier, zero-based sequence, node, event type, and structured payload. The payload MUST be the corresponding validated trace event with secret values redacted.

### Key Entities *(include if feature involves data)*

- **Request record**: A chat request identified by a unique `requestId`, with its `userId`, selected route and model, token and latency metrics, lifecycle outcome, and timing information.
- **Trace event**: A node-associated event belonging to one request, with a zero-based ordered position, occurrence time, and structured payload.
- **Log event**: A single-line structured record of event metadata that may be correlated to a request but excludes request and trace payload contents.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of chat response scenarios, the body `requestId` and `X-Request-Id` header are present and identical.
- **SC-002**: In 100% of successful and failed handled-request scenarios, a request can be retrieved with its accurate outcome and all metrics and trace events that were produced.
- **SC-003**: In all persistence scenarios, records remain retrievable after application restart and trace events retain their original order.
- **SC-004**: Every emitted event log line parses as exactly one JSON object, and no log line contains request/trace payloads or secret values.
- **SC-005**: Requests that do not exist produce a not-found response and never return another request's record or trace.

## Assumptions

- The `X-Request-Id` requirement refers to the response header. The service generates identifiers rather than trusting an identifier supplied by a caller.
- A request record is created once a `POST /chat` request reaches the application, including requests that later fail; metrics or trace fields that were not produced remain unavailable.
- Persisted metrics retain the metrics already produced by the chat flow; this feature does not redefine their meaning or add new metric categories.
- Trace payloads contain the structured node data needed for investigation. Secret values are redacted before they are stored or returned.
- Logs may include correlation and lifecycle metadata such as request ID, event name, outcome, and duration, but never request text, model output, trace payloads, or raw error content.
- The existing deployment boundary governs access to the request-inspection endpoint; adding a new authentication or authorization model is outside this feature.
- Event order is the order in which the application records events; when timestamps are equal, insertion order determines the returned order.
- Successful request records retain the named scalar metrics and identifiers in addition to the complete existing metrics object.
- The existing chat metric `promptTokens` is nullable; persistence and completion logs retain null when the provider did not report real token usage.
