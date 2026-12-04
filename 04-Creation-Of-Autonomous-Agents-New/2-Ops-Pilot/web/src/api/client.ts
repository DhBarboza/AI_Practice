import {
  ApprovalChatResponseSchema,
  ApprovalDecisionRequestSchema,
  ApprovalDecisionResponseSchema,
  ChatRequestSchema,
  ChatSuccessResponseSchema,
} from "./schemas.js";
import type {
  ApprovalDecisionResponse,
  ChatRequest,
  ChatSuccessResponse,
} from "./schemas.js";

export type ApiClientErrorKind =
  | "configuration"
  | "network"
  | "http"
  | "invalid_response";

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly kind: ApiClientErrorKind,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export interface ApiClientOptions {
  apiBaseUrl: string;
  fetchImpl?: typeof fetch;
}

export type ChatOutcome =
  | ({ kind: "answer" } & ChatSuccessResponse)
  | ({ kind: "approval" } & ReturnType<
      typeof ApprovalChatResponseSchema.parse
    >);

const DEFAULT_REQUEST_TIMEOUT_MS = 180_000;

function createEndpointUrl(apiBaseUrl: string, endpoint: string): string {
  let url: URL;
  try {
    url = new URL(apiBaseUrl);
  } catch {
    throw new ApiClientError("Enter a valid HTTP(S) API URL in settings.", "configuration");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.search.length > 0 ||
    url.hash.length > 0
  ) {
    throw new ApiClientError("Enter a valid HTTP(S) API URL in settings.", "configuration");
  }

  url.pathname = `${url.pathname.replace(/\/+$/, "")}/${endpoint}`;
  return url.toString();
}

function messageForHttpStatus(status: number): string {
  if (status === 400 || status === 422) {
    return "The request was not accepted. Check the message and API settings, then retry.";
  }
  if (status === 504) {
    return "The request timed out. Check the connection and try again.";
  }
  if (status === 409) {
    return "This approval was already decided. Refresh the conversation to review its current state.";
  }
  if (status === 503 || status >= 500) {
    return "OpsPilot is temporarily unavailable. Try again shortly.";
  }
  return "OpsPilot could not complete the request. Check the connection and try again.";
}

function networkErrorMessage(error: unknown): string {
  if (
    error instanceof DOMException &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  ) {
    return "The request timed out. Check the connection and try again.";
  }
  return "Could not reach OpsPilot. Check the API URL and CORS settings, then retry.";
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ApiClientError(
      "OpsPilot returned an invalid response. Try again or contact support.",
      "invalid_response",
    );
  }
}

export function createApiClient(options: ApiClientOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const chatUrl = createEndpointUrl(options.apiBaseUrl, "chat");

  return {
    async sendChat(input: ChatRequest): Promise<ChatOutcome> {
      const request = ChatRequestSchema.parse(input);
      let response: Response;
      try {
        response = await fetchImpl(chatUrl, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(DEFAULT_REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        throw new ApiClientError(networkErrorMessage(error), "network");
      }

      if (response.status !== 200 && response.status !== 202) {
        throw new ApiClientError(
          messageForHttpStatus(response.status),
          "http",
        );
      }

      const body = await readJson(response);
      if (response.status === 202) {
        const pending = ApprovalChatResponseSchema.safeParse(body);
        if (!pending.success) {
          throw new ApiClientError(
            "OpsPilot returned an invalid response. Try again or contact support.",
            "invalid_response",
          );
        }
        return { kind: "approval", ...pending.data };
      }

      const completed = ChatSuccessResponseSchema.safeParse(body);
      if (!completed.success) {
        throw new ApiClientError(
          "OpsPilot returned an invalid response. Try again or contact support.",
          "invalid_response",
        );
      }
      return { kind: "answer", ...completed.data };
    },

    async decideApproval(
      approvalIdInput: string,
      input: unknown,
    ): Promise<ApprovalDecisionResponse> {
      const approvalId = approvalIdInput.trim();
      if (!approvalId) {
        throw new ApiClientError(
          "OpsPilot returned an invalid approval identifier. Try again.",
          "configuration",
        );
      }
      const decision = ApprovalDecisionRequestSchema.parse(input);
      const url = createEndpointUrl(
        options.apiBaseUrl,
        `approvals/${encodeURIComponent(approvalId)}`,
      );
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(decision),
          signal: AbortSignal.timeout(DEFAULT_REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        throw new ApiClientError(networkErrorMessage(error), "network");
      }

      if (response.status !== 200) {
        throw new ApiClientError(
          messageForHttpStatus(response.status),
          "http",
        );
      }
      const body = await readJson(response);
      const parsed = ApprovalDecisionResponseSchema.safeParse(body);
      if (!parsed.success || parsed.data.approvalId !== approvalId) {
        throw new ApiClientError(
          "OpsPilot returned an invalid response. Try again or contact support.",
          "invalid_response",
        );
      }
      return parsed.data;
    },
  };
}
