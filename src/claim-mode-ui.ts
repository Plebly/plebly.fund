/**
 * Shared claim-mode chips / relative timers for home cards, proposal hero, builder panel.
 */

/** Application window is only for bounty + proposer_select. */
export function showApplicationWindow(
  proposalType: string,
  claimMode: string,
): boolean {
  return (
    String(proposalType || "bounty").toLowerCase() !== "direct" &&
    String(claimMode || "proposer_select") !== "first_bonded"
  );
}
import { isOpenToClaim } from "./builder";
import { listingPaysBuilder } from "./listing-route";
import { CLAIM_FLOOR_SATS } from "./config";
import type { Proposal } from "./types";
import { escapeHtml } from "./util";

export function relativeTimeLeft(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "";
  const ms = Date.parse(iso) - nowMs;
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "ending soon";
  const h = Math.floor(ms / 3_600_000);
  if (h < 48) return `${Math.max(1, h)}h left`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h left`;
}

/** Short chip label for catalogs (“Picks in 4d” / “Auto in 4d”). */
export function deadlineChipLabel(
  endsAt: string | null | undefined,
  kind: "picks" | "auto",
  nowMs = Date.now(),
): string {
  const verb = kind === "auto" ? "Auto" : "Picks";
  if (!endsAt) return kind === "auto" ? "Auto soon" : "Open to apply";
  const ms = Date.parse(endsAt) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return `${verb} soon`;
  const h = Math.floor(ms / 3_600_000);
  if (h < 24) return `${verb} in ${Math.max(1, h)}h`;
  const d = Math.ceil(h / 24);
  return `${verb} in ${d}d`;
}

export function picksInChipLabel(
  endsAt: string | null | undefined,
  nowMs = Date.now(),
): string {
  return deadlineChipLabel(endsAt, "picks", nowMs);
}

export type ClaimModeChipInput = Pick<
  Proposal,
  | "proposal_type"
  | "status"
  | "claimer"
  | "balance_sats"
  | "claim_mode"
  | "claim_apps_total"
  | "claim_apps_bonded"
  | "claim_phase"
  | "claim_window_ends_at"
  | "claim_decision_ends_at"
  | "funding_route"
>;

type ChipPayload = {
  label: string;
  title: string;
  endsAt?: string | null;
  chipKind?: "picks" | "auto" | "static";
  bonded?: number;
  /** Countdown refresh keeps this word. Escrow chips say bonded. */
  countWord?: "bonded" | "applied";
};

function chipPayload(
  p: ClaimModeChipInput,
  floor = CLAIM_FLOOR_SATS,
  nowMs = Date.now(),
): ChipPayload | null {
  if (String(p.proposal_type || "bounty").toLowerCase() === "direct") return null;
  if (!isOpenToClaim(p as Proposal, floor)) return null;

  const mode = String(p.claim_mode || "proposer_select");
  const bond = !listingPaysBuilder(p);
  const countWord = bond ? "bonded" : "applied";
  if (mode === "first_bonded") {
    return {
      label: bond ? "First bonded" : "First to apply",
      title: bond
        ? "First builder who pays the claim bond wins"
        : "First builder to apply wins",
      chipKind: "static",
    };
  }

  const bonded =
    typeof p.claim_apps_bonded === "number" ? p.claim_apps_bonded : null;
  const total =
    typeof p.claim_apps_total === "number" ? p.claim_apps_total : null;
  const phase = String(p.claim_phase || "");

  if (phase === "grace" && p.claim_decision_ends_at && bonded != null && bonded > 0) {
    const left = deadlineChipLabel(p.claim_decision_ends_at, "auto", nowMs);
    return {
      label: bond ? `${bonded} bonded · ${left}` : `${bonded} applied · ${left}`,
      title: bond
        ? "Decision grace — auto-awards earliest bond if no pick"
        : "Decision grace — auto-awards the earliest applicant if no pick",
      endsAt: p.claim_decision_ends_at,
      chipKind: "auto",
      bonded,
      countWord,
    };
  }

  if (bonded != null && bonded > 0) {
    const picks = deadlineChipLabel(p.claim_window_ends_at, "picks", nowMs);
    const label =
      bonded === 1 ? `1 applying · ${picks}` : `${bonded} applying · ${picks}`;
    return {
      label,
      title: bond
        ? "Builders applied with bond; proposer picks"
        : "Builders apply; the proposer picks",
      endsAt: p.claim_window_ends_at,
      chipKind: "picks",
      bonded,
    };
  }

  // Legacy: catalog sometimes counted pre-bond apps; apply is sync-bonded now.
  if (total != null && total > 0) {
    const label =
      total === 1 ? "1 applying" : `${total} applying`;
    return {
      label,
      title: bond
        ? "Builders applied with bond; proposer picks"
        : "Builders apply; the proposer picks",
      chipKind: "static",
      bonded: total,
    };
  }

  // No bonded applicants yet — don't surface a pick/auto countdown.
  return {
    label: "Open to apply",
    title: bond
      ? "Builders apply with bond; proposer picks"
      : "Builders apply; the proposer picks",
    chipKind: "static",
  };
}

function chipSpanHtml(
  payload: ChipPayload,
  className: string,
  id?: string,
): string {
  const data =
    payload.chipKind && payload.chipKind !== "static" && payload.endsAt
      ? ` data-claim-chip="${escapeHtml(payload.chipKind)}" data-claim-ends-at="${escapeHtml(payload.endsAt)}" data-claim-bonded="${payload.bonded ?? 0}" data-claim-count-word="${payload.countWord === "applied" ? "applied" : "bonded"}"`
      : "";
  const idAttr = id ? ` id="${escapeHtml(id)}"` : "";
  return `<span class="${className}"${idAttr} title="${escapeHtml(payload.title)}"${data}>${escapeHtml(payload.label)}</span>`;
}

/**
 * Home / hero chip for open bounties.
 * Prefer live catalog enrich (app counts + window ends) when present.
 */
export function claimModeChipHtml(
  p: ClaimModeChipInput,
  floor = CLAIM_FLOOR_SATS,
  nowMs = Date.now(),
): string {
  const payload = chipPayload(p, floor, nowMs);
  if (!payload) return "";
  return chipSpanHtml(payload, "project-card-open claim-mode-chip");
}

/** Hero meta chip (same semantics, compact). */
export function claimModeHeroChipHtml(
  p: ClaimModeChipInput,
  floor = CLAIM_FLOOR_SATS,
  nowMs = Date.now(),
): string {
  const payload = chipPayload(p, floor, nowMs);
  if (!payload) return "";
  return chipSpanHtml(
    payload,
    "proposal-meta-chip proposal-claim-mode",
    "proposal-claim-mode-chip",
  );
}

/** Recompute relative chip labels from data-* (home + hero countdown tick). */
export function refreshClaimModeChips(
  root: ParentNode = document,
  nowMs = Date.now(),
): void {
  root.querySelectorAll<HTMLElement>("[data-claim-chip][data-claim-ends-at]").forEach(
    (el) => {
      const kind = el.dataset.claimChip === "auto" ? "auto" : "picks";
      const endsAt = el.dataset.claimEndsAt || "";
      const bonded = Number(el.dataset.claimBonded || 0);
      const word = el.dataset.claimCountWord === "applied" ? "applied" : "bonded";
      const left = deadlineChipLabel(endsAt, kind, nowMs);
      if (kind === "auto") {
        el.textContent =
          bonded > 0 ? `${bonded} ${word} · ${left}` : left;
      } else if (bonded > 0) {
        el.textContent =
          bonded === 1 ? `1 applying · ${left}` : `${bonded} applying · ${left}`;
      } else {
        el.textContent = left;
      }
    },
  );
}

/** Relative deadline spans inside builder panel (`data-rel-deadline`). */
export function refreshRelDeadlines(
  root: ParentNode = document,
  nowMs = Date.now(),
): void {
  root.querySelectorAll<HTMLElement>("[data-rel-deadline]").forEach((el) => {
    const iso = el.dataset.relDeadline || "";
    const left = relativeTimeLeft(iso, nowMs);
    if (left) el.textContent = left;
  });
}
