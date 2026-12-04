import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiClientError, createApiClient } from "../api/client.js";
import {
  beginChatRequest,
  beginApprovalDecision,
  completeApprovalDecision,
  completeChatRequest,
  createInitialChatState,
  failChatRequest,
  failApprovalDecision,
  setChatDraft,
} from "../state/chat-state.js";
import ApprovalCard from "./ApprovalCard.js";
import TraceDisclosure from "./TraceDisclosure.js";

export interface ChatProps {
  apiBaseUrl: string | null;
  userId: string | null;
}

export default function Chat({ apiBaseUrl, userId }: ChatProps) {
  const [state, setState] = useState(createInitialChatState);
  const requestInFlight = useRef(false);
  const decisionsInFlight = useRef(new Set<string>());
  const client = useMemo(
    () =>
      apiBaseUrl && userId
        ? createApiClient({ apiBaseUrl })
        : null,
    [apiBaseUrl, userId],
  );
  const isLoading = state.requestStatus === "loading";
  const canSubmit =
    client !== null && userId !== null && state.draft.trim().length > 0;

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = state.draft.trim();
    if (!client || !userId || !message || requestInFlight.current) return;

    requestInFlight.current = true;
    setState((current) => beginChatRequest(current));
    try {
      const response = await client.sendChat({
        userId,
        message,
        ...(state.conversationId
          ? { conversationId: state.conversationId }
          : {}),
      });
      setState((current) =>
        completeChatRequest(current, message, response),
      );
    } catch (error) {
      if (!(error instanceof ApiClientError)) throw error;
      setState((current) => failChatRequest(current, error.message));
    } finally {
      requestInFlight.current = false;
    }
  }

  async function submitApprovalDecision(
    approvalId: string,
    decision: "approve" | "deny",
  ) {
    if (!client || decisionsInFlight.current.has(approvalId)) return;
    decisionsInFlight.current.add(approvalId);
    setState((current) =>
      beginApprovalDecision(current, approvalId, decision),
    );
    try {
      const result = await client.decideApproval(approvalId, { decision });
      setState((current) =>
        completeApprovalDecision(current, approvalId, result),
      );
    } catch (error) {
      if (!(error instanceof ApiClientError)) throw error;
      setState((current) =>
        failApprovalDecision(
          current,
          error.message,
          approvalId,
          decision,
        ),
      );
    } finally {
      decisionsInFlight.current.delete(approvalId);
    }
  }

  if (!client) {
    return (
      <div className="empty-state" role="status">
        <h2>Configure a conexão com a API</h2>
        <p>Abra as configurações para informar a URL do OpsPilot.</p>
      </div>
    );
  }

  return (
    <div className="chat-layout">
      {state.turns.length === 0 ? (
        <div className="empty-state chat-empty-state">
          <h2>Como posso ajudar no plantão?</h2>
          <p>Descreva o alerta ou a situação operacional que deseja investigar.</p>
        </div>
      ) : (
        <ol
          className="message-list"
          aria-label="Mensagens da conversa"
          aria-live="polite"
          aria-relevant="additions text"
        >
          {state.turns.map((turn) => (
            <li
              className={`message-card message-${turn.role}`}
              key={turn.id}
            >
              <p className="message-author">
                {turn.role === "user" ? "Você" : "OpsPilot"}
              </p>
              {turn.role === "approval" ? (
                <>
                  <ApprovalCard
                    approvalId={turn.approvalId}
                    summary={turn.summary}
                    status={turn.status}
                    errorMessage={turn.errorMessage}
                    retryDecision={turn.retryDecision}
                    result={turn.result}
                    onDecision={(approvalId, decision) => {
                      void submitApprovalDecision(approvalId, decision);
                    }}
                  />
                  <TraceDisclosure trace={turn.trace} />
                </>
              ) : (
                <p className="message-content">{turn.content}</p>
              )}
              {turn.role === "assistant" ? (
                <>
                  <p className="message-metadata">Request {turn.requestId}</p>
                  <TraceDisclosure trace={turn.trace} />
                </>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      <div className="chat-controls">
        {state.requestStatus === "error" && state.errorMessage ? (
          <p className="status-message status-error" role="alert">
            {state.errorMessage}
          </p>
        ) : null}
        {isLoading ? (
          <p className="loading-message" role="status">
            OpsPilot está analisando sua solicitação…
          </p>
        ) : null}
        <form className="composer" onSubmit={submitMessage}>
          <label htmlFor="chat-message">Mensagem</label>
          <textarea
            id="chat-message"
            name="message"
            rows={3}
            value={state.draft}
            onChange={(event) =>
              setState((current) => setChatDraft(current, event.target.value))
            }
            placeholder="Descreva o que está acontecendo…"
            disabled={isLoading}
            required
          />
          <div className="composer-footer">
            <p>Não inclua credenciais ou segredos na conversa.</p>
            <button
              className="button-primary"
              type="submit"
              disabled={!canSubmit || isLoading}
            >
              {isLoading ? "Enviando…" : "Enviar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
