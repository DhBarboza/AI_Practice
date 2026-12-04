# Quickstart: OpsPilot War Room Web

## Prerequisites

- Node.js 24 LTS and npm
- API dependencies installed at the repository root
- The configured OpsPilot SQLite database
- A trusted API deployment boundary; CORS does not authenticate approval requests

## Configure the API

Set `OPSPILOT_CORS_ORIGINS` to a comma-separated list of exact origins serving the web application, for example `https://war-room.example`. Do not include paths or wildcards. For local development, allow the exact Vite development origin (normally `http://localhost:5173`) explicitly. CORS is not authentication; keep the API behind the deployment's trusted access boundary.

Start the API using the existing repository command:

```sh
npm run http
```

## Run the web application

From the repository root:

```sh
npm run web:dev
```

Open the Vite development URL, configure the API base URL using the settings gear, and submit a chat message. Verify `/chat`, conversation reuse, and the “Ver raciocínio” trace disclosure.

## Validate approval behavior

Use a deterministic strategy/test fixture that proposes `open_incident` or `resolve_incident`:

1. Verify chat returns HTTP 202 and the SQLite approval is pending without changing the incident data.
2. Verify the web client shows the summary and both decision actions.
3. Approve once and verify the action result and terminal state are persisted.
4. Repeat the same decision and verify the saved result is returned without applying the mutation twice.
5. Deny a separate pending approval and verify the operational state is unchanged.
6. Submit the opposite decision to a resolved approval and verify HTTP 409 with no additional mutation.
7. Verify allowed and disallowed CORS preflights using the exact configured origin.

## Build and validate the deployment path

```sh
npm run web:build
npm run typecheck
npm test
```

Serve the generated static output with `/opspilot/` mapped to the web build directory and configure fallback to its `index.html`. Verify direct navigation and refresh under `/opspilot/`; confirm built asset URLs also remain under `/opspilot/`.

The Vite build output is `web/dist/`. The root `npm test` command runs the Node tests for both `src/` and `web/src/`; `npm run typecheck` checks the API and strict browser TypeScript projects.

See the [chat and approval API contract](./contracts/chat-approval-api.md), [UI contract](./contracts/war-room-ui.md), and [data model](./data-model.md) for request, response, persistence, and state semantics.

## Browser validation record

Validated at `http://127.0.0.1:5173/opspilot/` with deterministic Playwright route fixtures; no live API or operational data was used.

- Direct navigation and reload at `/opspilot/` loaded the war room. A valid API URL and the selected light theme remained configured after reload.
- A malformed API URL produced an accessible inline alert. The settings dialog focused its URL field, trapped keyboard focus, closed with Escape, and returned focus to its trigger.
- At a 390 px viewport, the page and settings dialog had no horizontal overflow. The dialog fit within the viewport.
- With `prefers-reduced-motion: reduce`, computed animation and transition durations were `0.01ms`.
- A mocked HTTP 200 displayed its answer and ordered typed trace; the next request reused the returned `conversationId`.
- A mocked HTTP 202 displayed a separate pending approval card. Approve submitted only `{ "decision": "approve" }` and changed the card to its approved state.
- A mocked HTTP 500 with a private provider body displayed a sanitized recovery message and preserved the operator's draft.
- Light and dark themes rendered correctly. The application returned to its unconfigured state after the browser test fixtures were removed.
