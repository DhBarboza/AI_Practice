# Data Model: OpsPilot War Room Web

## Browser API Setting

| Field | Type | Validation / meaning |
|---|---|---|
| `apiBaseUrl` | URL string | Absolute HTTP(S) API origin or base path; no credentials, query, or fragment. Trailing slashes are normalized before endpoint paths are appended. |
| `userId` | opaque string | Browser-generated stable identifier required by the current chat contract; not an authenticated principal. |
| `theme` | `system`, `light`, or `dark` | Optional local display preference; defaults to system preference. |

Settings are stored in the browser profile. They contain no API key or other authentication credential.

## Chat Turn

| Field | Type | Validation / meaning |
|---|---|---|
| `message` | non-empty string | Operator input sent to `POST /chat`. |
| `userId` | non-empty string | Browser-scoped API user identifier. |
| `conversationId` | string, optional | Existing conversation identifier returned by the API and reused for subsequent turns. |
| `requestId` | string | Opaque server-generated identifier returned in the response body and `X-Request-Id`. |
| `answer` | string | Present for HTTP 200 only. |
| `trace` | typed event array | Ordered route/thought/plan/critique/action/observation/summarize/fallback events. |
| `metrics` | existing chat metrics | Validated metrics returned with either accepted chat outcome. |

The client uses a discriminated turn outcome: successful answer (HTTP 200), pending approval (HTTP 202), or sanitized error. Pending approval is not rendered as a completed answer.

## Approval

| Field | Type | Validation / meaning |
|---|---|---|
| `approvalId` | opaque identifier | Server-generated ID for one immutable pending intent. |
| `requestId` | string | Originating chat request ID. |
| `conversationId` | string | Conversation in which the operation was proposed. |
| `operation` | enum | Initially `open_incident` or `resolve_incident`; never supplied or modified by the decision client. |
| `arguments` | operation-specific strict object | Persisted server-side, validated by the existing operation input schema. |
| `summary` | non-empty string | Human-readable description derived from validated operation arguments. |
| `status` | enum | `pending`, `approved`, or `denied`; terminal states cannot transition again. |
| `createdAt` | ISO timestamp | Time the intent is persisted. |
| `decidedAt` | ISO timestamp or null | Set once when a terminal decision commits. |
| `result` | validated operation result or null | Stored with the decision so a retry returns the prior result without re-executing the mutation. |

### State transitions

```text
pending -> approved
pending -> denied
approved -> approved (identical retry returns saved result)
denied -> denied (identical retry returns saved result)
approved -X-> denied
denied -X-> approved
```

The state transition and approved operational mutation occur in one SQLite transaction. A denied operation is never executed. Only one pending write intent is created for a chat request; read-only tool calls remain unaffected.

## Request Observability Extension

Add `pending_approval` to persisted request status and its strict schemas. It represents a completed HTTP request whose response was HTTP 202; persist its completion time, trace, and available metrics. It counts toward request totals, is not an error, and has an observed response latency. Approval decision status is modeled by the approval record rather than retroactively changing the original request's HTTP outcome.

## CORS Configuration

`OPSPILOT_CORS_ORIGINS` is a comma-separated list of exact HTTP(S) origins. Validate and normalize each origin during API startup. Reject wildcard entries, URL paths, user information, query strings, and fragments. Permit only required methods and headers; do not enable cross-origin credentials.
