# Research: OpsPilot War Room Web

## Decisions

### Web application layout and deployment

- **Decision**: Add a separate `web/` npm workspace using Vite, React, and strict TypeScript; build a static client configured with the Vite public base `/opspilot/`. The deployment host must serve the app entry point for direct navigation and refresh under that base path.
- **Rationale**: Vite's documented `base` option rewrites generated asset URLs for a nested deployment, and its production output is intended for static hosting. A separate workspace gives the UI its own entry point and configuration without replacing the existing Express API.
- **Alternatives considered**: Serving the web application from the API root was rejected because the requested UI is explicitly placed in `web/` and the API URL is configurable. A root-relative Vite build was rejected because it breaks under `/opspilot/`.
- **Sources**: [Vite public base path](https://vite.dev/guide/build#public-base-path); npm registry package metadata checked on 2026-12-03: Vite 8.4.1 supports Node `^20.19.0 || >=22.12.0`; React and React DOM 19.3.1 are available.

### Frontend state, contracts, and validation

- **Decision**: Keep request lifecycle in a discriminated client state (idle, loading, success, approval-pending, error), validate request/response JSON at the API boundary with Zod, and render the typed trace in a disclosure associated with its answer or approval.
- **Rationale**: The chat and approval card have distinct outcomes; explicit state prevents HTTP 202 from being rendered as a completed answer and provides a focused unit-test surface. The existing project already uses Zod and strict TypeScript.
- **Alternatives considered**: A generic unvalidated JSON viewer was rejected because trace data is a typed discriminated union and approval data controls operational actions. Adding a separate state-management library was rejected because the scope does not require one.
- **Sources**: [React TypeScript guidance](https://react.dev/learn/typescript); project precedent: `src/agents/types.ts` defines strict discriminated trace-event schemas.

### Human approval and persistence

- **Decision**: Persist a validated, allow-listed action intent when a mutating operational tool is requested. Do not run that operation in the chat request. Return a 202 pending-approval result and execute the stored operation only after an explicit decision. Make decision state and operational mutation atomic and idempotent in the existing SQLite `OpsStore` boundary. Do not resume model execution after the decision.
- **Rationale**: The current ReAct and Plan-and-Execute strategies invoke tools directly, and there is no durable graph checkpoint. Persisted intent plus an atomic single-use decision directly supports the requested approve/deny card, survives process restarts, avoids duplicate mutations, and keeps decision processing independent from model availability. Using the existing `node:sqlite` store preserves the constitution's database requirement.
- **Alternatives considered**:
  - LangGraph `interrupt()` and `Command({ resume })` are the idiomatic pause/resume mechanism, but require a persistent checkpointer and stable `thread_id`. The documented SQLite checkpointer is a separate package using `better-sqlite3`, which conflicts with the repository's explicit use of Node `node:sqlite`; implementing a custom checkpoint saver adds substantial scope and would persist full graph state.
  - In-memory approval state was rejected because a server restart would lose pending decisions.
  - Executing the mutation and then asking for approval was rejected because approval must precede any state change.
- **Sources**: [LangGraph interrupts](https://docs.langchain.com/oss/javascript/langgraph/interrupts) (pause/resume requires a checkpointer and the same thread ID; production should use a durable checkpointer); [LangGraph checkpointer libraries](https://docs.langchain.com/oss/javascript/langgraph/checkpointers) (`@langchain/langgraph-checkpoint-sqlite` is a separate package); npm registry metadata checked on 2026-12-03: the SQLite checkpointer 1.1.1 depends on `better-sqlite3`; [OpsPilot tool definitions](../../src/agents/tools.ts) and [strategy executor](../../src/agents/plan-and-execute.ts) show direct synchronous write-tool invocation today.

### Approval decision contract and idempotency

- **Decision**: Use `POST /approvals/:approvalId` with a strict approve/deny body. Persist pending, approved, and denied states, the original validated action, and the terminal result. A repeated identical decision returns the stored terminal result; a different decision after resolution returns a sanitized conflict. Limit the first release to one pending mutating action per chat request.
- **Rationale**: An opaque approval ID associates the card with one server-owned action intent. The caller chooses only the decision and cannot change the operation or arguments. A single atomic store operation ensures retried HTTP requests cannot execute the mutation twice.
- **Alternatives considered**: Accepting arbitrary tool names or arguments from the browser was rejected because it would allow the client to alter the action after review. Allowing multiple independent intents per turn was deferred to keep the 202 response/card contract unambiguous.
- **Sources**: Repository domain operations are already Zod-validated in `src/agents/store.ts`; current persisted writes are implemented by `src/store/sqlite-ops-store.ts`.

### CORS policy and deployment trust

- **Decision**: Configure the Express API with exact allowed origins supplied by `OPSPILOT_CORS_ORIGINS`. Validate entries as HTTP(S) origins; reject wildcard, path, user-info, and malformed values. Support only the methods and headers needed by the browser chat and decision operations, answer preflight before JSON parsing, and do not enable credentials.
- **Rationale**: The React application may be served on a different origin, and JSON POSTs require browser preflight. An explicit allow-list enables deployment-specific origins without reflecting arbitrary origins. CORS only governs browser access; it does not authenticate callers, so approval routes remain behind the deployment's trusted access boundary.
- **Alternatives considered**: `Access-Control-Allow-Origin: *` and origin reflection were rejected because they grant arbitrary web origins access. Treating CORS as authorization was rejected because non-browser clients ignore it.
- **Sources**: [Express CORS middleware documentation](https://github.com/expressjs/cors#readme) explains exact origins and preflight; [MDN CORS guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) describes browser enforcement. Registry metadata checked on 2026-12-03: `cors` 2.8.6 supports Node >=18.

### Design, accessibility, and errors

- **Decision**: Follow `.github/instructions/design.instructions.md`: 4 px-based spacing scale; semantic visual hierarchy; separate empty, loading, and error states; both light and dark themes; keyboard access, visible focus, accessible labels, AA contrast, reduced motion, and responsive layouts.
- **Rationale**: This design instruction applies to every file under `web/**` and captures the user-provided product design constraints for the war room.
- **Alternatives considered**: Adding a UI framework or component library was rejected because no such system is requested or already present in the repository; semantic HTML and focused CSS are sufficient for this scope.
- **Sources**: [React accessible dialog guidance](https://react.dev/reference/react/useEffect#controlling-a-non-react-widget); repository instruction: `.github/instructions/design.instructions.md`.

## Constraints and Risks

- The API currently requires a `userId`; the client creates and persists an opaque browser-scoped identifier. It is not a login identity or proof of authorization.
- Existing `/chat` has no 202 branch, and current request status schemas only model in-progress, ok, error, and timeout. The plan adds an explicit `pending_approval` HTTP-completion state and keeps it out of the error count.
- Existing OpsPilot deployment has no authentication middleware. Exact-origin CORS alone cannot secure approval routes. The feature preserves the stated assumption that the deployment already limits API access to trusted callers; public deployments need an access-control layer before approval operations can be exposed.
- A pending approval contains a model-proposed action. The service must derive its summary from validated, allow-listed arguments, store those arguments server-side, and never trust a replacement action from a decision request.
