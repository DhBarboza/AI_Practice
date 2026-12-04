import {
  ApprovalChatResponseSchema,
  ApprovalDecisionResponseSchema,
  ChatSuccessResponseSchema,
} from "../api/schemas.js";
import type {
  ApprovalDecisionResponse,
  TraceEvent,
} from "../api/schemas.js";
import type { ChatOutcome } from "../api/client.js";

export interface UserChatTurn {
  id: string;
  role: "user";
  content: string;
}

export interface AssistantChatTurn {
  id: string;
  role: "assistant";
  content: string;
  requestId: string;
  trace: TraceEvent[];
}

export interface ApprovalChatTurn {
  id: string;
  role: "approval";
  requestId: string;
  conversationId: string;
  approvalId: string;
  summary: string;
  trace: TraceEvent[];
  status: "pending" | "submitting" | "approved" | "denied";
  errorMessage: string | null;
  retryDecision?: "approve" | "deny";
  result?: ApprovalDecisionResponse["result"];
}

export type ChatTurn = UserChatTurn | AssistantChatTurn | ApprovalChatTurn;

export interface ChatState {
  turns: ChatTurn[];
  draft: string;
  conversationId: string | null;
  requestStatus: "idle" | "loading" | "error";
  errorMessage: string | null;
}

export function createInitialChatState(): ChatState {
  return {
    turns: [],
    draft: "",
    conversationId: null,
    requestStatus: "idle",
    errorMessage: null,
  };
}

export function setChatDraft(state: ChatState, draft: string): ChatState {
  return {
    ...state,
    draft,
    ...(state.errorMessage ? { requestStatus: "idle" as const } : {}),
    errorMessage: null,
  };
}

export function beginChatRequest(state: ChatState): ChatState {
  return {
    ...state,
    requestStatus: "loading",
    errorMessage: null,
  };
}

export function completeChatRequest(
  state: ChatState,
  submittedMessage: string,
  input: ChatOutcome,
): ChatState {
  const { kind, ...body } = input;
  const response =
    kind === "answer"
      ? { kind, ...ChatSuccessResponseSchema.parse(body) }
      : { kind, ...ApprovalChatResponseSchema.parse(body) };
  const responseTurn: AssistantChatTurn | ApprovalChatTurn =
    response.kind === "answer"
      ? {
          id: response.requestId,
          role: "assistant",
          content: response.answer,
          requestId: response.requestId,
          trace: response.trace,
        }
      : {
          id: response.requestId,
          role: "approval",
          requestId: response.requestId,
          conversationId: response.conversationId,
          approvalId: response.approval.approvalId,
          summary: response.approval.summary,
          trace: response.trace,
          status: "pending",
          errorMessage: null,
        };
  return {
    ...state,
    turns: [
      ...state.turns,
      {
        id: `${response.requestId}:user`,
        role: "user",
        content: submittedMessage,
      },
      responseTurn,
    ],
    draft: "",
    conversationId: response.conversationId,
    requestStatus: "idle",
    errorMessage: null,
  };
}

export function beginApprovalDecision(
  state: ChatState,
  approvalId: string,
  decision: "approve" | "deny",
): ChatState {
  const turn = state.turns.find(
    (candidate): candidate is ApprovalChatTurn =>
      candidate.role === "approval" && candidate.approvalId === approvalId,
  );
  if (!turn || turn.status !== "pending") return state;

  return {
    ...state,
    turns: state.turns.map((candidate) =>
      candidate === turn
        ? {
            ...turn,
            status: "submitting",
            errorMessage: null,
            retryDecision: decision,
          }
        : candidate,
    ),
  };
}

export function completeApprovalDecision(
  state: ChatState,
  approvalId: string,
  input: ApprovalDecisionResponse,
): ChatState {
  const response = ApprovalDecisionResponseSchema.parse(input);
  if (response.approvalId !== approvalId) {
    throw new Error("Approval response identifier does not match the request.");
  }
  return {
    ...state,
    turns: state.turns.map((turn) =>
      turn.role === "approval" && turn.approvalId === approvalId
        ? {
            ...turn,
            status: response.status,
            errorMessage: null,
            retryDecision: undefined,
            ...(response.result ? { result: response.result } : {}),
          }
        : turn,
    ),
  };
}

export function failApprovalDecision(
  state: ChatState,
  safeMessage: string,
  approvalId: string,
  decision: "approve" | "deny",
): ChatState {
  return {
    ...state,
    turns: state.turns.map((turn) =>
      turn.role === "approval" &&
      turn.approvalId === approvalId &&
      turn.status === "submitting"
        ? {
            ...turn,
            status: "pending",
            errorMessage: safeMessage,
            retryDecision: decision,
          }
        : turn,
    ),
  };
}

export function failChatRequest(
  state: ChatState,
  safeMessage: string,
): ChatState {
  return {
    ...state,
    requestStatus: "error",
    errorMessage: safeMessage,
  };
}
