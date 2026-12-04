import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import ApprovalCard from "./ApprovalCard.js";

const baseProps = {
  approvalId: "approval-1",
  summary: "Open a high-severity incident for Checkout",
  status: "pending" as const,
  onDecision() {},
};

test("approval card exposes explicit decision controls and locks both while submitting", () => {
  const html = renderToStaticMarkup(
    createElement(ApprovalCard, {
      ...baseProps,
      status: "submitting",
    }),
  );

  assert.match(html, /aria-label="Aprovação pendente"/);
  assert.match(html, /Aprovar/);
  assert.match(html, /Negar/);
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
});

test("approval card communicates terminal state and recoverable errors", () => {
  const approved = renderToStaticMarkup(
    createElement(ApprovalCard, {
      ...baseProps,
      status: "approved",
    }),
  );
  const retryable = renderToStaticMarkup(
    createElement(ApprovalCard, {
      ...baseProps,
      errorMessage: "Try again.",
      retryDecision: "approve",
    }),
  );

  assert.match(approved, /Aprovado/);
  assert.match(retryable, /Try again\./);
  assert.match(retryable, /Tentar novamente/);
});
