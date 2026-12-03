# War Room Chat and Approval API Contract

## `POST /chat`

### Request

```http
POST /chat
Content-Type: application/json
Origin: https://war-room.example
```

```json
{
  "userId": "browser-<opaque-id>",
  "message": "Open an incident for the payment outage",
  "conversationId": "optional-existing-conversation-id"
}
```

The existing strict request fields remain authoritative: `userId` and `message` are required; `conversationId`, `strategy`, and `reflect` are optional. Unknown fields are rejected.

### HTTP 200

A chat turn with no pending approval returns the existing answer, typed trace, metrics, and conversation identifier, with `requestId` added:

```json
{
  "requestId": "req-<opaque-id>",
  "answer": "The current operational summary.",
  "trace": [],
  "metrics": {},
  "conversationId": "conv-<opaque-id>"
}
```

The `X-Request-Id` response header contains the same ID as the body.

### HTTP 202

If a mutating operational tool is proposed, the API persists the action intent without executing it and returns:

```json
{
  "requestId": "req-<opaque-id>",
  "conversationId": "conv-<opaque-id>",
  "approval": {
    "approvalId": "approval-<opaque-id>",
    "summary": "Open a high-severity incident for Payments"
  },
  "trace": [],
  "metrics": {}
}
```

The response does not contain a completed `answer`. The trace uses the existing typed event union and may contain a pending action proposal. Action arguments are validated and redacted according to existing trace-redaction rules. Only one pending mutation is permitted per request.

## `POST /approvals/:approvalId`

### Request

```http
POST /approvals/approval-<opaque-id>
Content-Type: application/json
Origin: https://war-room.example
```

```json
{ "decision": "approve" }
```

The body is strict and accepts only `approve` or `deny`. The client cannot provide or modify an operation or its arguments.

### HTTP 200

The first successful decision returns the immutable approval ID and terminal status. Approved decisions include the validated operation result; denied decisions do not include an executed result.

```json
{
  "approvalId": "approval-<opaque-id>",
  "status": "approved",
  "result": {
    "id": "inc-123",
    "status": "open"
  }
}
```

An identical retry returns the same saved result without re-running the mutation.

### Errors

- `400`: malformed body or invalid decision; sanitized JSON error.
- `404`: unknown approval ID; generic error.
- `409`: approval already reached the opposite terminal decision; no mutation occurs.
- `500`: unexpected internal failure; sanitized response with no raw exception.

## CORS

The API reads exact permitted web origins from `OPSPILOT_CORS_ORIGINS`. It handles `OPTIONS` preflight for the chat and approval operations, permits only required methods and `Content-Type`, does not allow wildcard origins or credentials, and varies responses by `Origin`.

CORS is a browser policy, not authentication or authorization. The API deployment must continue to restrict access to trusted callers independently.
