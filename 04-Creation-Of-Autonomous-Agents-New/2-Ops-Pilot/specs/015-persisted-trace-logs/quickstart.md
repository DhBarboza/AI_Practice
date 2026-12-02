# Quickstart: Persisted Trace and JSON Logs

## Prerequisites

- Node.js 24 LTS
- Project dependencies installed
- No model-provider credentials are needed for the deterministic test scenarios

## Validate the feature

Run the focused tests for the HTTP contract, SQLite request store, logger, and trace redaction:

```sh
node --import tsx --test \
  src/http/server.test.ts \
  src/store/sqlite-request-store.test.ts \
  src/obs/logger.test.ts \
  src/obs/trace-redaction.test.ts
```

Expected outcomes:

- A fake chat strategy returns a body `requestId` equal to the `X-Request-Id` header.
- Successful and failed chat requests can be retrieved, with their persisted metrics/outcome and trace events in order.
- Unknown request IDs return 404.
- A file-backed request store retains records after close and reopen; isolated tests use `:memory:`.
- Each captured logger line parses as one JSON object and contains only metadata.
- Secret-bearing trace values are redacted before persistence.

Run the repository-required checks:

```sh
npm run typecheck
npm test
```

No live model or network call is required for these checks.

## Manual API verification

When running the service in a controlled environment, submit a valid existing `/chat` request and capture its returned `requestId`. Confirm the response header has the same value, then call `GET /requests/<requestId>`. The result should contain the stored request outcome, metrics when available, and an ordered trace. Do not place real secrets or sensitive production content in manual test requests.
