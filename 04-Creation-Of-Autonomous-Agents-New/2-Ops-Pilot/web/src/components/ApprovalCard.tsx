import React from "react";
import type { ApprovalDecisionResponse } from "../api/schemas.js";

export interface ApprovalCardProps {
  approvalId: string;
  summary: string;
  status: "pending" | "submitting" | "approved" | "denied";
  errorMessage?: string | null;
  retryDecision?: "approve" | "deny";
  result?: ApprovalDecisionResponse["result"];
  onDecision: (approvalId: string, decision: "approve" | "deny") => void;
}

export default function ApprovalCard({
  approvalId,
  summary,
  status,
  errorMessage,
  retryDecision,
  result,
  onDecision,
}: ApprovalCardProps) {
  const isPending = status === "pending";
  const isDecisionOpen = isPending || status === "submitting";
  const statusLabel =
    status === "approved"
      ? "Aprovado"
      : status === "denied"
        ? "Negado"
        : status === "submitting"
          ? "Salvando decisão…"
          : "Aguardando decisão";

  return (
    <React.Fragment>
      <section
        className={`approval-card approval-${status}`}
        aria-label={
          status === "approved"
            ? "Aprovação concluída"
            : status === "denied"
              ? "Aprovação negada"
              : "Aprovação pendente"
        }
        aria-live="polite"
        data-approval-id={approvalId}
      >
        <div className="approval-card-heading">
          <h2>Confirmação necessária</h2>
          <p className="approval-status">{statusLabel}</p>
        </div>
        <p className="approval-summary">{summary}</p>
        {status === "approved" && result ? (
          <p className="approval-result">
            Incidente {result.id} —{" "}
            {result.status === "open" ? "aberto" : "resolvido"}.
          </p>
        ) : null}
        {errorMessage ? (
          <p className="status-message status-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {isDecisionOpen ? (
          <div className="approval-actions">
            {retryDecision ? (
              <button
                className="button-primary"
                type="button"
                onClick={() => onDecision(approvalId, retryDecision)}
              >
                Tentar novamente
              </button>
            ) : null}
            <button
              className="button-primary"
              type="button"
              disabled={!isPending}
              onClick={() => onDecision(approvalId, "approve")}
            >
              Aprovar
            </button>
            <button
              className="button-secondary"
              type="button"
              disabled={!isPending}
              onClick={() => onDecision(approvalId, "deny")}
            >
              Negar
            </button>
          </div>
        ) : null}
      </section>
    </React.Fragment>
  );
}
