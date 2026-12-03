# Quickstart: Request Statistics

## Prerequisites

- Node.js 24 LTS
- Project dependencies installed
- A request store initialized with the existing SQLite `requests` schema
- No model-provider credentials are needed

## Validate the feature

Run the focused tests:

```sh
node --import tsx --test \
  src/services/request-stats-service.test.ts \
  src/store/sqlite-request-store.test.ts \
  src/http/server.test.ts
```

Expected outcomes:

- The default and explicit `since` windows include only requests started within the selected interval.
- Totals and route/model breakdowns agree with deterministic persisted inputs.
- Errors, prompt tokens, unreported-token counts, and nearest-rank latency percentiles follow the [API contract](./contracts/stats-api.md).
- Free models contribute zero cost; paid or unidentified models without price data remain unpriced.
- Invalid ranges return HTTP 400, and empty windows return valid zero/empty summaries.

Run the repository-required checks:

```sh
npm run typecheck
npm test
```
