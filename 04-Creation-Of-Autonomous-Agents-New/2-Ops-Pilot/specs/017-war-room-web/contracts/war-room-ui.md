# War Room UI Contract

## Application shell

- The static web application is deployed under `/opspilot/`; direct navigation and refresh at that path load the application.
- A settings gear opens a labelled settings panel with the current API base URL. Saving validates an absolute HTTP(S) URL and persists the selection in the browser profile.
- If no valid API URL is configured, the chat composer remains unavailable and the UI directs the operator to settings.
- The browser creates and persists a random `userId` for the existing API contract. It is not described as an authenticated identity.

## Chat

- The composer sends a strict request to `<apiBaseUrl>/chat`, reusing the active `conversationId` after the API returns one.
- HTTP 200 renders an assistant answer and a “Ver raciocínio” disclosure.
- Loading state prevents duplicate message submission while the request is pending.
- Recoverable errors preserve the operator's draft. Errors do not expose credentials, raw provider data, or exceptions.
- API URL values and chat/trace content are not logged.

## Typed trace disclosure

- Each answer or pending approval has an independent “Ver raciocínio” disclosure.
- The disclosure renders events in response order, labels each event type, and shows its type-specific fields.
- The supported event types are `route`, `thought`, `plan`, `critique`, `action`, `observation`, `summarize`, and `fallback`.
- Empty traces show a concise empty message. Unknown future event types render as safe text/data fields and do not break the conversation.
- Use semantic disclosure controls, keyboard-operable interaction, visible focus, and accessible names.

## Approval card

- HTTP 202 renders a visually distinct pending card with the server-provided summary and explicit Approve and Deny buttons. It is not rendered as a completed assistant answer.
- While a decision is in progress, both decision buttons are disabled and the card communicates the pending state.
- On success, the card displays Approved or Denied; on recoverable failure, it remains visible and communicates a safe retry or support action.
- Repeated identical submissions are safe; contradictory terminal decisions are surfaced as conflicts.
- Decision state is conveyed by text and visual treatment, never by color alone.

## Design and accessibility

- Follow `.github/instructions/design.instructions.md` for visual hierarchy, the 4 px-based spacing scale, empty/loading/error states, dark mode, keyboard support, contrast, reduced motion, touch targets, and responsive behavior.
