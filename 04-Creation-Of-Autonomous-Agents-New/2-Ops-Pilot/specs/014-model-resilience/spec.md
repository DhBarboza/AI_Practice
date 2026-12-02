# Feature Specification: Model Resilience

**Feature Branch**: `014-model-resilience`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Resiliência de modelo:
- .env:
- fábrica model.ts: withRetry no primário; withFallbacks([reserva])
- Trace: evento "fallback"; metrics.modelUsed.
- Caso nada funcione, 503"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Continue Requests with a Reserve Model (Priority: P1)

An on-call operator submits a chat request while the primary model provider is temporarily failing. OpsPilot retries the primary within a bounded policy, then uses a configured reserve model so the operator can still receive an answer without changing the request.

**Why this priority**: A temporary primary-model outage should not unnecessarily block production support work when a reserve model is available.

**Independent Test**: Simulate the primary model exhausting its retry attempts and the reserve model succeeding. Verify that the request completes with the reserve model's answer and that the response identifies the model that generated the answer.

**Acceptance Scenarios**:

1. **Given** a working primary model, **When** OpsPilot handles a model-backed request, **Then** the request succeeds using the primary and no fallback event is recorded.
2. **Given** the primary model fails transiently and later succeeds within the retry limit, **When** OpsPilot handles a request, **Then** the primary answer is returned without invoking the reserve model.
3. **Given** the primary exhausts its retry limit and the reserve model is configured and available, **When** OpsPilot handles a request, **Then** the reserve model is attempted and its answer is returned successfully.

### User Story 2 - Receive a Clear Service-Unavailable Result (Priority: P1)

An operator receives a clear indication that OpsPilot could not complete a request because none of its configured models were available, rather than receiving a misleading success or an opaque server error.

**Why this priority**: Clients need to distinguish exhausted model capacity from invalid requests or unrelated application failures so they can retry appropriately.

**Independent Test**: Simulate the primary exhausting retries and the reserve failing. Verify that the request returns HTTP 503 with a stable, sanitized error response and no fabricated answer.

**Acceptance Scenarios**:

1. **Given** both configured models are unavailable after their permitted attempts, **When** a model-backed request is handled, **Then** the HTTP endpoint returns status 503 and does not return a success-shaped chat response.
2. **Given** model attempts fail, **When** the error response or trace is inspected, **Then** it contains no API key, raw provider response, or other secret material.
3. **Given** no reserve model is configured and the primary is unavailable after retries, **When** a model-backed request is handled, **Then** OpsPilot returns the same HTTP 503 outcome without repeatedly attempting a nonexistent reserve.

### User Story 3 - Inspect Model Failover (Priority: P2)

An operator investigating a response can determine whether a reserve model was used and which model generated the final answer.

**Why this priority**: Model selection and failover visibility help operators assess response provenance and diagnose provider instability.

**Independent Test**: Force a successful fallback and inspect the response trace and metrics. Confirm that the trace records the fallback at the originating graph node and that `modelUsed` identifies the reserve model.

**Acceptance Scenarios**:

1. **Given** a request that succeeds on the primary, **When** its response is inspected, **Then** `metrics.modelUsed` identifies the primary model and the trace contains no fallback event.
2. **Given** a request that succeeds on the reserve, **When** its response is inspected, **Then** the trace contains a `"fallback"` event identifying the originating node and the primary-to-reserve transition, and `metrics.modelUsed` identifies the reserve.
3. **Given** multiple model calls during one request and one or more use the reserve, **When** the response is inspected, **Then** each transition is recorded and `metrics.modelUsed` identifies the model that generated the final answer.

### Edge Cases

- The primary succeeds after a retry: the reserve is not called and `modelUsed` remains the primary.
- The reserve model is not configured: the primary remains usable; if it exhausts retries, the request returns 503.
- The reserve model fails after the primary has exhausted retries: the request returns 503 and preserves only sanitized failover diagnostics.
- A permanent configuration or request-validation error occurs: it is not treated as a transient provider outage and does not trigger a misleading fallback success.
- A non-model tool fails during a request: model failover does not mask the tool failure as model unavailability.
- A request uses more than one model-backed component: every reserve transition is traced, while `metrics.modelUsed` refers to the model that generated the final answer.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST support a primary model identifier and an optional reserve model identifier through environment configuration. The existing primary configuration MUST remain valid for deployments that have not configured a reserve model.
- **FR-002**: The system MUST apply a finite retry policy to transient primary-model failures before attempting the reserve model.
- **FR-003**: The system MUST attempt the configured reserve model after the primary exhausts its permitted retries, and MUST return the successful model-generated result if the reserve succeeds.
- **FR-004**: Every reserve-model activation in the user-facing response path MUST add a `"fallback"` event to the request trace. The event MUST identify the originating graph node and the primary-to-reserve model transition without including credentials or raw provider error content.
- **FR-005**: A successful chat response MUST include `metrics.modelUsed`, identifying the configured model that generated the final answer.
- **FR-006**: If all configured models fail for a model-backed request, the HTTP endpoint MUST return status 503 with a stable, sanitized error response. It MUST NOT return a success-shaped answer or claim that a model was used.
- **FR-007**: Model configuration, retry, and failover failures MUST NOT expose API keys, raw provider response bodies, or secret environment values in traces or HTTP responses.
- **FR-008**: Failures unrelated to model availability, including invalid requests and operational tool failures, MUST retain their existing error handling and MUST NOT be misreported as exhausted model capacity.
- **FR-009**: The system MUST include deterministic tests for primary success, primary retry recovery, reserve success, missing reserve configuration, total model failure, fallback trace attribution, and `metrics.modelUsed`, without requiring live provider access.

### Key Entities *(include if feature involves data)*

- **Model Configuration**: The primary and optional reserve model identifiers used for model-backed requests; credentials remain separate secret configuration.
- **Fallback Trace Event**: A request trace item identifying the node that activated failover, the primary and reserve model identifiers, and a sanitized failure category.
- **Model Usage Metric**: The model identifier that generated the final answer for a successful response.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In all deterministic scenarios where the primary succeeds within its retry limit, the request completes using the primary and does not activate the reserve.
- **SC-002**: In all deterministic scenarios where the primary exhausts retries and the reserve succeeds, the request completes successfully, records the fallback transition, and reports the reserve in `metrics.modelUsed`.
- **SC-003**: In all deterministic scenarios where every configured model fails, the HTTP endpoint returns 503 rather than 500 or a successful chat response.
- **SC-004**: No model-failure trace or HTTP error response contains API credentials or raw provider error bodies.
- **SC-005**: All primary, reserve, and total-failure scenarios are reproducible without live provider access.

## Assumptions

- The existing primary model identifier remains `OPENROUTER_MODEL`; the optional reserve identifier uses the existing `.env.example` name `OPENROUTER_MODEL_FALLBACK` and the existing `OPENROUTER_API_KEY`.
- Retries are bounded and apply to transient primary-provider failures; the exact count and backoff policy are implementation decisions for planning.
- The reserve is attempted only after primary retries are exhausted and is not itself retried in this feature.
- `metrics.modelUsed` is the model identifier that generated the final answer, while the trace records every reserve activation that occurred during the request.
- The detached learning-reflector call remains asynchronous and non-fatal; its fallback diagnostics are handled out-of-band and are not added to the already assembled chat response trace or metrics.
- If all model attempts fail, a normal `ChatResponse` and its metrics are not fabricated; the endpoint returns a sanitized 503 response.
- Existing conversation persistence behavior is otherwise unchanged, including the handling of the user turn when model execution fails.
