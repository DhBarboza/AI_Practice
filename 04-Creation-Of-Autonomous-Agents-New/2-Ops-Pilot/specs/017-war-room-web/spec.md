# Feature Specification: OpsPilot War Room Web

**Feature Branch**: `017-war-room-web`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "War room web/ (Vite + React + TS) com as instructions de design: chat -> /chat, com 'ver raciocínio' abrindo o trace tipado. 202 vira cartão aprovar/negar; engrenagem com URL da API; base /opspilot/; CORS"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Send and review an OpsPilot chat (Priority: P1)

As an on-call operator, I want to ask OpsPilot questions in a war-room chat and see its response, so that I can investigate operational situations from one web interface.

**Why this priority**: Sending a message and receiving an answer is the core value of the war room.

**Independent Test**: Point the web interface at a deterministic chat API and verify a message is sent to `/chat`, the answer appears in the transcript, and a later message continues the same conversation.

**Acceptance Scenarios**:

1. **Given** a valid API URL and an empty chat, **When** the operator submits a non-empty message, **Then** the interface sends it to the API's `/chat` endpoint and displays the returned answer.
2. **Given** an existing chat conversation, **When** the operator submits another message, **Then** the interface continues that conversation using the identifier returned by the API.
3. **Given** the API returns a validation, availability, timeout, or server error, **When** the response is received, **Then** the interface displays a clear recoverable error without exposing raw exceptions or credentials.

---

### User Story 2 - Inspect typed reasoning (Priority: P1)

As an on-call operator, I want to open “Ver raciocínio” for an answer and inspect its typed trace, so that I can understand the steps and tools behind the response.

**Why this priority**: Inspectable reasoning is an explicit design requirement and helps operators evaluate answers before acting on them.

**Independent Test**: Provide a response containing several different trace event types and verify that the operator can reveal all events in their original order with their type-specific information.

**Acceptance Scenarios**:

1. **Given** an answer with a trace, **When** the operator chooses “Ver raciocínio”, **Then** an expandable trace view opens for that answer.
2. **Given** a trace containing route, thought, plan, critique, action, observation, summarize, or fallback events, **When** the trace view is open, **Then** each event is identified by type and rendered with its relevant structured fields in sequence.
3. **Given** no trace events are returned, **When** the operator opens the trace view, **Then** the interface reports that no reasoning events are available rather than displaying a failure.

---

### User Story 3 - Decide a pending approval (Priority: P1)

As an on-call operator, I want an HTTP 202 response to appear as an approval card with approve and deny choices, so that I can make the requested operational decision from the war room.

**Why this priority**: An approval-required response is not a completed answer; the operator needs a clear, deliberate decision path.

**Independent Test**: Return a deterministic 202 approval response, verify the card's context and both choices, then verify the selected choice is submitted and the card reflects the resulting state.

**Acceptance Scenarios**:

1. **Given** a `/chat` response with HTTP 202 requiring approval, **When** the response is displayed, **Then** the interface shows a distinct pending-approval card with its summary and does not present it as a completed answer.
2. **Given** a pending-approval card, **When** the operator chooses approve or deny, **Then** the selected decision is submitted once to the API's approval-decision operation and the card cannot be submitted again while the decision is pending.
3. **Given** a decision submission succeeds or fails, **When** its result is received, **Then** the card shows the resulting state or a recoverable error without losing its approval context.

---

### User Story 4 - Configure the API connection (Priority: P1)

As an on-call operator, I want to set the API URL from the settings gear, so that the war room can connect to the OpsPilot service for my environment.

**Why this priority**: The chat and approval workflows depend on connecting to the correct API deployment.

**Independent Test**: Change the API URL in settings, reload the page, and verify that a subsequent chat request uses the saved URL.

**Acceptance Scenarios**:

1. **Given** the settings panel is open, **When** the operator saves a valid API base URL, **Then** the interface uses that URL for future API requests.
2. **Given** a saved API URL, **When** the page is reloaded, **Then** the URL remains configured.
3. **Given** a malformed URL or a connection blocked by CORS, **When** the operator tries to send a message, **Then** the interface shows a specific, actionable connection error and does not silently fall back to another API.
4. **Given** the application is opened or refreshed under `/opspilot/`, **When** the page loads, **Then** the war room is available without a not-found response.

### Edge Cases

- The API URL is empty, malformed, unreachable, or changes while a request is in flight.
- The API returns malformed JSON, an unexpected status, an empty answer, or a trace event type the interface does not recognize.
- The 202 response lacks the approval identifier or summary required to render an approval card.
- A decision is retried, submitted after the approval has already been resolved, or receives an unexpected result.
- A user submits multiple messages while an earlier request is pending.
- The API denies the web application's CORS preflight or does not allow the configured web origin.
- The web application is loaded directly or refreshed at a nested path below `/opspilot/`.
- The trace contains no events or includes a large number of events.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The web application MUST be reachable under the `/opspilot/` base path, including when a user directly opens or reloads a page at that path.
- **FR-002**: The chat MUST send the operator's message to the configured API's `/chat` endpoint and display a successful response as an assistant answer.
- **FR-003**: The chat MUST retain and reuse the conversation identifier returned by the API for subsequent messages in the active conversation.
- **FR-004**: The web client MUST provide the `userId` required by the existing `/chat` request contract. The browser-generated identifier is scoped to the local browser profile and is not presented as authenticated identity.
- **FR-005**: For an answer with a trace, the interface MUST provide a “Ver raciocínio” control that reveals the ordered, typed trace with type-specific fields.
- **FR-006**: The trace view MUST support the event types currently returned by OpsPilot: route, thought, plan, critique, action, observation, summarize, and fallback.
- **FR-007**: When `/chat` returns HTTP 202 for a pending approval, the interface MUST show a separate approval card with clear approve and deny choices.
- **FR-008**: An HTTP 202 response from `/chat` MUST include a unique `approvalId` and a human-readable summary for the pending action.
- **FR-009**: The API MUST provide an approval-decision operation that accepts a pending approval identifier and exactly one decision: approve or deny. Its successful response MUST identify the approval and its resulting state.
- **FR-010**: An approval decision MUST be applied at most once. Approve MUST authorize the pending operational action once; deny MUST cancel it without executing it. Repeated decisions MUST NOT repeat the action.
- **FR-011**: The interface MUST submit the chosen decision to the API's approval-decision operation and show whether the action was approved, denied, or could not be completed.
- **FR-012**: Approval controls MUST prevent duplicate submissions while a decision is being processed and MUST show whether the decision succeeded or failed.
- **FR-013**: A settings control MUST allow the operator to view and change the API base URL. A saved URL MUST remain configured after a page reload.
- **FR-014**: The web interface MUST use the configured API base URL consistently for chat and approval requests and MUST NOT silently redirect requests to another API.
- **FR-015**: The API deployment MUST allow browser requests and preflight requests from the configured web application's origin for chat and approval-decision operations; it MUST NOT rely on an unrestricted wildcard origin.
- **FR-016**: Network, CORS, validation, timeout, and server failures MUST be shown as recoverable, sanitized messages. The interface MUST NOT expose raw exceptions, credentials, or provider error bodies.
- **FR-017**: Chat messages, API URLs, and trace contents MUST NOT be written to application logs or used as credentials. The API URL setting is local configuration, not an authentication secret.
- **FR-018**: The first version MUST require approval before any operational tool action that changes persisted operational state; read-only actions do not require approval.

### Key Entities

- **Chat message**: An operator message or assistant answer in the active conversation, including its display state and associated response metadata.
- **Typed trace event**: A structured event returned with an answer, identified by event type and ordered within the reasoning trace.
- **Pending approval**: A unique approval identifier, human-readable action summary, and decision state for an operational action awaiting the operator.
- **API connection setting**: The API base URL selected for the web application and retained for later visits from the same browser profile.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In all successful chat test scenarios, the operator sees the returned answer and can continue the same active conversation.
- **SC-002**: In all trace test scenarios, every supported event is displayed once, in response order, with its event type identifiable.
- **SC-003**: In every approval test scenario, an HTTP 202 is represented as pending approval and offers both approve and deny choices.
- **SC-004**: In all settings test scenarios, a saved API URL is still selected after a page reload and is used by the next request.
- **SC-005**: Direct navigation and refresh at the application's configured deployment path load the war room rather than a not-found page.
- **SC-006**: Operators receive a clear recovery action for invalid URLs, unavailable APIs, and blocked cross-origin requests, with no raw exception or credential shown.

## Assumptions

- The existing OpsPilot `/chat` endpoint is the chat service. Its current request contract requires `userId` and `message`, and may include `conversationId`; its successful response includes `answer`, `trace`, `metrics`, and `conversationId`.
- A browser-generated `userId` is sufficient for the existing API in this feature; authentication and cross-device identity are out of scope.
- The active conversation is continued while the current chat state is available in the browser. Restoring a prior transcript after a full reload is out of scope unless separately requested.
- The API URL is persisted as a local browser preference. No API credentials are introduced by this feature.
- If no API URL is supplied by the deployment or saved locally, the interface prompts the operator to configure one before sending a request.
- The API operator configures CORS to allow the deployed web application's exact origin. The web client cannot bypass a server's CORS policy.
- The requested client lives in `web/`, uses Vite, React, and TypeScript, and is deployed under `/opspilot/`.
- The first version does not add an alert/incident dashboard, statistics screens, authentication, or restoration of prior chat transcripts.
- This feature includes adding the approval workflow to the OpsPilot API. Its 202 response includes `requestId` and an `approval` object with `approvalId` and `summary`; the exact decision-operation URL and request format are design details for the planning phase.
- Any tool action that changes persisted operational state requires approval; read-only tool actions may run without it. A denied action is not executed, and repeated decision requests never repeat an action.
