import { listingPaysBuilder } from "./listing-route";
import { isKnownProposalStatus, type Proposal } from "./types";
import { escapeHtml, html } from "./util";
import { displayHandle } from "./display-names";

const CLOSED_OUTCOME: Record<string, string> = {
  completed: "Shipped",
  declined: "Declined",
  declined_fundable: "Declined",
  underfunded: "Underfunded",
  refunding: "Refunding",
  redirected: "Redirected",
};

/** One muted sentence under the title when the public status is closed. */
export function projectOutcomeHtml(
  status: string,
  shippedBy?: string | null,
  paysBuilder = false,
): string {
  const s = String(status || "").toLowerCase();
  if (paysBuilder && (PAID_ON_DIRECT.has(s) || s === "underfunded")) {
    const text =
      s === "underfunded"
        ? "The gift window ended."
        : "Donors paid the builder.";
    return html`<p class="proposal-outcome muted" id="proposal-outcome">${text}</p>`.value;
  }
  const label = CLOSED_OUTCOME[s];
  if (!label) return "";
  // Handle as @handle; a raw nostr/gh key as a short key (a5a2…33f6), no @.
  const who = displayHandle(shippedBy);
  const text =
    label === "Shipped" && who ? `Shipped by ${who}.` : `${label}.`;
  return html`<p class="proposal-outcome muted" id="proposal-outcome">${text}</p>`.value;
}

const PAID_ON_DIRECT = new Set([
  "refunding",
  "redirected",
  "redirect_pending",
  "abandoned_vote",
]);

/** Public status when the listing pays the builder. Escrow labels stay the default. */
export function directStatusLabel(status: string): string | null {
  const s = String(status || "").toLowerCase();
  if (s === "listed") return "Listed";
  if (s === "funding" || s === "claimable") return "Open";
  if (PAID_ON_DIRECT.has(s)) return "Paid";
  if (s === "underfunded") return "Ended";
  return null;
}

export function statusLabel(status: string, paysBuilder = false): string {
  const s = String(status || "").toLowerCase();
  if (paysBuilder) {
    const direct = directStatusLabel(s);
    if (direct) return direct;
  }
  if (s === "listed") return "Listed — still raising";
  if (s === "claimable") return "Claimable";
  if (s === "in_review") return "In review";
  if (s === "voided") return "Voided";
  if (s === "bounty_settled") return "Bounty paid";
  if (!isKnownProposalStatus(s)) return "Unavailable";
  // One label map: never a raw `in_review`; sentence case like the cases above.
  const words = s.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function statusClass(status: string): string {
  const s = String(status || "").toLowerCase();
  if (["listed", "claimable", "completed", "bounty_settled"].includes(s)) return "status-good";
  if (
    ["claimed", "in_review", "funding", "abandoned_vote", "underfunded"].includes(s)
  ) {
    return "status-active";
  }
  if (
    ["declined", "rejected", "refunding", "redirected", "redirect_pending", "voided"].includes(s)
  ) {
    return "status-bad";
  }
  return "status-neutral";
}

/** Status pill for cards/hero — same canonical labels as filters. */
export function statusPillHtml(status: string, paysBuilder = false): string {
  const s = String(status || "").toLowerCase();
  if (!s) return "";
  const cls =
    paysBuilder && PAID_ON_DIRECT.has(s) ? "status-good" : statusClass(s);
  return html`<span class="pill pill-status ${cls}">${statusLabel(s, paysBuilder)}</span>`.value;
}

export type ProposalStep =
  | "List"
  | "Fund"
  | "Award"
  | "Build"
  | "Review"
  | "Rebuttal"
  | "Release"
  | "Pay";

export function proposalCurrentStep(p: Proposal): ProposalStep {
  const status = String(p.status || "");
  const isDirect = String(p.proposal_type || "bounty") === "direct";
  const paysBuilder = listingPaysBuilder(p);
  if (paysBuilder && (p.release_blocked_reason || status === "completed")) return "Pay";
  if (p.release_blocked_reason) return "Release";
  if (status === "completed") return "Release";
  if (status === "rejected") return "Rebuttal";
  if (status === "in_review") return "Review";
  if (status === "claimed") return "Build";
  if (status === "claimable" && !isDirect) return "Award";
  if (status === "claimable" || status === "listed" || status === "funding") return "Fund";
  return "List";
}

export function proposalStepperHtml(p: Proposal): string {
  const isDirect = String(p.proposal_type || "bounty") === "direct";
  const last: ProposalStep = listingPaysBuilder(p) ? "Pay" : "Release";
  const current = proposalCurrentStep(p);
  const steps: ProposalStep[] = isDirect
    ? ["List", "Fund", "Build", "Review", last]
    : ["List", "Fund", "Award", "Build", "Review", last];
  if (current === "Rebuttal") steps.splice(steps.indexOf("Review") + 1, 0, "Rebuttal");
  const currentIdx = steps.indexOf(current);
  const items = steps.map((step, i) => {
    const state = i === currentIdx ? "current" : i < currentIdx ? "done" : "todo";
    return state === "current"
      ? html`<li class="proposal-step proposal-step-${state}" aria-current="step">${step}</li>`
      : html`<li class="proposal-step proposal-step-${state}">${step}</li>`;
  });
  return html`<ol class="proposal-stepper" aria-label="Project path">${items}</ol>`.value;
}
