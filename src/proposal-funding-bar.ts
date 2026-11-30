import {
  isBlockedStatus,
  isCatalogVoided,
  isDirectProposal,
  isOpenToClaim,
  isTakenStatus,
} from "./builder";
import { isFundableStatus } from "./config";
import type { Proposal, ProposalMilestone } from "./types";
import { escapeHtml, formatSats } from "./util";
import { isClosedToFundsStatus } from "./builder";

/**
 * Compact meter for cards/lists.
 * Scale = max(floor, target) so claim floor is never shown as the funding ceiling
 * when a soft target exists. Green to floor; tertiary toward target; orange past scale.
 */
export function fundingBarTrackHtml(
  funded: number,
  floor: number,
  variant: "progress" | "proposal-progress" = "proposal-progress",
  target: number | null = null,
): string {
  const safeFloor = Math.max(1, floor);
  const targetSats =
    target != null && Number.isFinite(target) && target > 0
      ? Math.floor(target)
      : 0;
  const scale = Math.max(safeFloor, targetSats || safeFloor);
  const fillPct = Math.min(100, (Math.max(0, funded) / scale) * 100);
  const floorPct = Math.min(100, (safeFloor / scale) * 100);

  if (funded <= safeFloor || scale <= safeFloor) {
    return `<div class="${variant}" role="progressbar" aria-label="Funding progress" aria-valuemin="0" aria-valuemax="${scale}" aria-valuenow="${Math.round(funded)}"><span class="progress-floor" style="width:${fillPct}%"></span></div>`;
  }
  if (funded <= scale) {
    const greenPct = Math.min(fillPct, floorPct);
    const restPct = Math.max(0, fillPct - greenPct);
    return `<div class="${variant}" role="progressbar" aria-label="Funding progress" aria-valuemin="0" aria-valuemax="${scale}" aria-valuenow="${Math.round(funded)}"><span class="progress-floor" style="width:${greenPct}%"></span>${
      restPct > 0
        ? `<span class="progress-toward-target" style="width:${restPct}%"></span>`
        : ""
    }</div>`;
  }
  const greenPct = Math.max(0.5, (safeFloor / funded) * 100);
  const orangePct = Math.max(0, 100 - greenPct);
  return `<div class="${variant} is-overfunded" role="progressbar" aria-label="Funding progress" aria-valuemin="0" aria-valuemax="${Math.round(funded)}" aria-valuenow="${Math.round(funded)}"><span class="progress-floor" style="width:${greenPct}%"></span><span class="progress-over" style="width:${orangePct}%"></span></div>`;
}

export type FundingBarMarker = {
  sats: number;
  kind: "floor" | "threshold";
  id?: string;
  label?: string;
};

/** Scale + markers for detail funding bar (claim floor always; optional thresholds). */
export function fundingBarScale(
  floor: number,
  target: number | null,
  milestones: ProposalMilestone[] = [],
): { scale: number; markers: FundingBarMarker[] } {
  const safeFloor = Math.max(1, floor);
  const thresholds: { sats: number; id?: string; label?: string }[] = [];
  for (const m of milestones) {
    const sats = m.funding_threshold_sats;
    if (typeof sats === "number" && Number.isFinite(sats) && sats >= 1) {
      thresholds.push({
        sats,
        id: m.id,
        label: m.id || undefined,
      });
    }
  }
  const highest = thresholds.reduce((m, t) => Math.max(m, t.sats), 0);
  const targetSats =
    target != null && Number.isFinite(target) && target > 0
      ? Math.floor(target)
      : 0;
  const scale = Math.max(safeFloor, targetSats || safeFloor, highest);
  const markers: FundingBarMarker[] = [
    { sats: safeFloor, kind: "floor", label: "Opens" },
  ];
  for (const t of thresholds) {
    markers.push({
      sats: Math.floor(t.sats),
      kind: "threshold",
      id: t.id,
      label: t.label,
    });
  }
  markers.sort((a, b) => a.sats - b.sats);
  return { scale, markers };
}

function fundingDetailTrackHtml(
  funded: number,
  floor: number,
  scale: number,
  markers: FundingBarMarker[],
  /** When false, claimed/closed listings avoid "Opens for builders" / open-floor wording. */
  openCopy = true,
): string {
  const safeScale = Math.max(1, scale);
  const fillPct = Math.min(100, (funded / safeScale) * 100);
  const overTarget = funded > safeScale;
  const showLocks = markers.some((m) => m.kind === "threshold");
  const ticks = markers
    .map((m) => {
      const left = Math.min(100, Math.max(0, (m.sats / safeScale) * 100));
      const unlocked = funded >= m.sats;
      const lock =
        showLocks && m.kind === "threshold"
          ? unlocked
            ? ""
            : `<span class="funding-marker-lock" aria-hidden="true"></span>`
          : "";
      const state = unlocked ? "is-unlocked" : "is-locked";
      const kind = m.kind === "floor" ? "floor" : "threshold";
      const label =
        m.kind === "floor"
          ? openCopy
            ? `Applications open at ${formatSats(m.sats)}, ${unlocked ? "reached" : "not yet"}`
            : `Opened at ${m.sats.toLocaleString()} sats, ${unlocked ? "reached" : "not yet"}`
          : `Milestone ${m.label || m.id || ""} ${m.sats.toLocaleString()} sats, ${unlocked ? "unlocked" : "locked"}`;
      return `<span class="funding-marker funding-marker-${kind} ${state}" style="left:${left}%" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${lock}<span class="funding-marker-tick"></span></span>`;
    })
    .join("");
  const overClass = overTarget ? " is-overfunded" : "";
  const floorPct = Math.min(100, (Math.max(1, floor) / safeScale) * 100);
  let fillHtml: string;
  if (funded <= Math.max(1, floor) || floor >= safeScale) {
    fillHtml = `<span class="progress-floor" style="width:${fillPct}%"></span>`;
  } else if (funded <= safeScale) {
    const greenPct = Math.min(fillPct, floorPct);
    const restPct = Math.max(0, fillPct - greenPct);
    fillHtml = `<span class="progress-floor" style="width:${greenPct}%"></span>${
      restPct > 0
        ? `<span class="progress-toward-target" style="width:${restPct}%"></span>`
        : ""
    }`;
  } else {
    const greenPct = Math.max(0.5, (Math.max(1, floor) / funded) * 100);
    const orangePct = Math.max(0, 100 - greenPct);
    fillHtml = `<span class="progress-floor" style="width:${greenPct}%"></span><span class="progress-over" style="width:${orangePct}%"></span>`;
  }
  return `<div class="proposal-progress proposal-progress-detail${overClass}" role="progressbar" aria-label="Funding progress" aria-valuemin="0" aria-valuemax="${safeScale}" aria-valuenow="${Math.round(funded)}">
      <div class="proposal-progress-fill">${fillHtml}</div>
      <div class="funding-markers">${ticks}</div>
    </div>`;
}

/** Soft target only — claim floor is a minimum to start work, never a funding ceiling. */
export function fundingTargetSats(target: number | null | undefined): number | null {
  if (target != null && Number.isFinite(target) && target > 0) {
    return Math.floor(target);
  }
  return null;
}

/** True only when funded past the soft target (not merely past the claim floor). */
export function isPastFundingTarget(
  funded: number,
  target: number | null | undefined,
): boolean {
  const t = fundingTargetSats(target);
  return t != null && funded > t;
}

export function overfundRatioLabel(funded: number, target: number): string {
  const ratio = funded / Math.max(1, target);
  if (ratio < 1.05) return "";
  const pretty =
    ratio >= 100
      ? `${Math.round(ratio)}×`
      : ratio >= 10
        ? `${ratio.toFixed(0)}×`
        : `${ratio.toFixed(1)}×`;
  return `${pretty} target`;
}

/** Optional lifecycle fields so the meter does not say Open to apply when awarded. */
export type FundingProgressContext = {
  status?: string | null;
  claimer?: string | null;
  proposal_type?: string | null;
};

function fundingClosedLabel(status: string): string {
  const s = String(status || "").toLowerCase();
  if (s === "claimed") return "Claimed";
  if (s === "in_review") return "In review";
  if (s === "rejected") return "Rejected";
  if (s === "completed") return "Completed";
  return "Applications closed";
}

/**
 * True only for a real balance. `null` / `undefined` / NaN mean unknown: a
 * shared row with `balance_sats: null`, a row missing from the catalog
 * (treated as shared), or a mempool read that failed or timed out. 0 is a
 * real balance and still draws the meter.
 */
export function isKnownBalance(balance: number | null | undefined): balance is number {
  return typeof balance === "number" && Number.isFinite(balance);
}

/** Shown in place of the meter when the balance is unknown. Never a 0 meter. */
export function balanceUnavailableHtml(): string {
  return `<p class="funding-balance-unknown muted">Balance temporarily unavailable.</p>`;
}

/** Never show a negative or fractional sats count. */
function satsFloor(n: number): number {
  return Math.max(0, Math.floor(n));
}

/** Bare sats count ("2,500") for "X of Y sats" copy. */
function satsNumber(n: number): string {
  return n.toLocaleString("en-US");
}

export function fundingProgressHtml(
  balance: number | null | undefined,
  floor: number,
  target: number | null,
  milestones: ProposalMilestone[] = [],
  ctx: FundingProgressContext = {},
): string {
  // Unknown balance: no meter, no "0 raised", no "… to open" (BeTheChange777).
  if (!isKnownBalance(balance)) return balanceUnavailableHtml();
  // Clamp once: a negative or fractional read never shows as "-5 of …".
  const funded = satsFloor(balance);
  const { scale, markers } = fundingBarScale(floor, target, milestones);
  const pastFloor = funded >= floor;
  const eligibility = {
    status: ctx.status ?? "claimable",
    claimer: ctx.claimer ?? null,
    balance_sats: funded,
    proposal_type: ctx.proposal_type ?? "bounty",
    // This meter is the escrow pot. A direct listing uses directGiftMeterHtml.
    funding_route: "multisig",
  } as Proposal;
  const open = isOpenToClaim(eligibility, floor);
  const taken =
    isTakenStatus(String(eligibility.status)) || Boolean(eligibility.claimer);
  const targetSats = fundingTargetSats(target);
  const over = isPastFundingTarget(funded, targetSats);
  const remaining = Math.max(0, floor - funded);
  const hasTarget = targetSats != null;
  const floorPct = Math.min(
    999,
    Math.round((funded / Math.max(1, floor)) * 100),
  );
  const targetPct = hasTarget
    ? Math.min(999, Math.round((funded / Math.max(1, targetSats!)) * 100))
    : floorPct;
  const s = String(eligibility.status || "").toLowerCase();
  // Finished: what it raised has left escrow, so a "0 sats (0%)" meter would
  // read as a failure. Say it settled; never draw a 0% track.
  if ((s === "completed" || s === "bounty_settled") && funded <= 0) {
    return `<div class="funding-meter funding-meter-settled">
      <div class="funding-meter-top">
        <span class="funding-meter-label">${s === "completed" ? "Completed" : "Bounty paid"}</span>
        <span class="funding-meter-goal">Paid out on-chain</span>
      </div>
    </div>`;
  }
  const stillRaising = !taken && isFundableStatus(s);
  const label = over
    ? "Fully funded"
    : open
      ? "Open to apply"
      : taken || !stillRaising
        ? fundingClosedLabel(String(eligibility.status))
        : pastFloor
          ? isDirectProposal(eligibility)
            ? "Receiving"
            : "Applications closed"
          : `${formatSats(remaining)} to open`;
  const labelClass = over
    ? " overfunded"
    : open
      ? " claimable"
      : "";
  // One target at a time, one term ("to open"; never "floor"): while still
  // raising, the amount to open until it opens, then the goal (past the goal:
  // "Fully funded", no %). Once taken / in review / finished: just "X raised".
  const openCopy = !taken && (open || !pastFloor);
  const goalLine = !stillRaising
    ? `${formatSats(funded)} raised`
    : !pastFloor
      ? `${formatSats(funded)} raised · Applications open at ${formatSats(floor)}`
      : hasTarget
        ? over || targetPct >= 100
          ? `${formatSats(funded)} raised · goal ${formatSats(targetSats!)}`
          : `${satsNumber(funded)} of ${formatSats(targetSats!)} goal (${targetPct}%)`
        : `${formatSats(funded)} raised`;

  return `<div class="funding-meter" data-funding-scale="${scale}">
      <div class="funding-meter-top">
        <span class="funding-meter-label${labelClass}">${label}</span>
        <span class="funding-meter-goal sats">${goalLine}</span>
      </div>
      ${fundingDetailTrackHtml(funded, floor, scale, markers, openCopy)}
    </div>`;
}

/**
 * Recorded gifts on a direct-builder listing. These coins are already paid
 * to the builder, so the strip never uses a claim floor or "to open".
 */
export function directGiftMeterHtml(
  balance: number | null | undefined,
  target: number | null | undefined,
  variant: "card" | "detail",
): string {
  if (!isKnownBalance(balance)) return "";
  const paid = satsFloor(balance);
  const goal = fundingTargetSats(target);
  const line = goal
    ? `${satsNumber(paid)} of ${formatSats(goal)} paid`
    : `${formatSats(paid)} paid`;
  if (variant === "card") {
    return `<div class="project-card-meter">
    <div class="project-card-meter-top">
      <span>Paid to the builder</span>
      <span class="sats">${line}</span>
    </div>
  </div>`;
  }
  return `<div class="proposal-funding-bar" data-direct-gift="1">
    <div class="funding-meter">
      <div class="funding-meter-top">
        <span class="funding-meter-label">Paid to the builder</span>
        <span class="funding-meter-goal sats">${line}</span>
      </div>
    </div>
  </div>`;
}

/** Slim funding strip under the hero: progress only, no duplicate stat cards. */
export function proposalFundingBarHtml(
  balance: number | null | undefined,
  floor: number,
  target: number | null,
  milestones: ProposalMilestone[] = [],
  ctx: FundingProgressContext = {},
): string {
  // Declined, voided, refunding, unknown, …: no hero meter ("… to open" /
  // "Applications closed"). Callers without a status context keep the meter.
  if ("status" in ctx && isClosedToFundsStatus(ctx.status)) return "";
  // Unknown balance: no .proposal-funding-bar at all, so nothing later
  // (ballot chrome, claim-view confirmed balance) can paint a meter into it.
  // Only updateProposalFundingBar with `recoverUnknown` (a non-shared row's
  // own good read) may swap this placeholder for the meter.
  if (!isKnownBalance(balance)) {
    return `<div class="proposal-funding-unknown">${balanceUnavailableHtml()}</div>`;
  }
  return `<div class="proposal-funding-bar" data-milestones="${milestones.length}">
    ${fundingProgressHtml(balance, floor, target, milestones, ctx)}
  </div>`;
}

/**
 * Replace the live funding bar when confirmed balance changes.
 *
 * When first paint had no balance (hero shows "Balance temporarily
 * unavailable." and no bar), a later good read only draws the meter if the
 * caller passes `recoverUnknown: true`, which callers do only for a non-shared
 * row reading its own address (`balanceAddressFor` non-null). Shared,
 * escrow_shared, missing-row and ambiguous rows never get a meter this way.
 * The meter is the first-paint markup (proposalFundingBarHtml); this path
 * writes no "added" text.
 */
export function updateProposalFundingBar(
  root: ParentNode,
  balance: number,
  floor: number,
  target: number | null,
  milestones: ProposalMilestone[] = [],
  ctx: FundingProgressContext = {},
  opts: { recoverUnknown?: boolean } = {},
): void {
  if (!isKnownBalance(balance)) return;
  const host = root.querySelector(".proposal-funding-bar");
  if (!host) {
    if (!opts.recoverUnknown) return;
    const unknown = root.querySelector(".proposal-funding-unknown");
    if (unknown) {
      unknown.outerHTML = proposalFundingBarHtml(balance, floor, target, milestones, ctx);
    }
    return;
  }
  // A shared row's "Awaiting confirmation" block (#62, data-shared-pending) is
  // not a meter and never becomes one from a balance update.
  if (host.hasAttribute("data-shared-pending")) return;
  if (host.hasAttribute("data-direct-gift")) return;
  const prevUnlocked = new Set(
    [...host.querySelectorAll(".funding-marker.is-unlocked")].map(
      (el) => (el as HTMLElement).style.left,
    ),
  );
  host.innerHTML = fundingProgressHtml(balance, floor, target, milestones, ctx);
  for (const el of host.querySelectorAll(".funding-marker.is-unlocked")) {
    const left = (el as HTMLElement).style.left;
    if (!prevUnlocked.has(left) && el.classList.contains("funding-marker-threshold")) {
      el.classList.add("funding-marker-pulse");
    }
  }
}

/**
 * escrow_shared row (workers#50) with no confirmed own funding yet
 * (balance_sats null): still fundable → "Awaiting confirmation" with no sats
 * line and no bar; terminal (voided, settled, declined, completed,
 * catalog-blocked) → "" (no meter). Null for every other row, which keeps the
 * normal meter. Shared by the home card and the proposal detail page.
 */
export function sharedEscrowPendingHtml(
  p: Proposal,
  variant: "card" | "detail",
): string | null {
  if (p.escrow_shared !== true || p.balance_sats != null) return null;
  const status = String(p.status || "");
  const fundable =
    isFundableStatus(status) &&
    !isBlockedStatus(status) &&
    p.accepting_funds !== false &&
    !isCatalogVoided(p);
  if (!fundable) return "";
  return variant === "card"
    ? `<div class="project-card-meter">
    <div class="project-card-meter-top">
      <span class="muted">Awaiting confirmation</span>
    </div>
  </div>`
    : `<div class="proposal-funding-bar" data-shared-pending="1">
    <div class="funding-meter">
      <div class="funding-meter-top">
        <span class="funding-meter-label muted">Awaiting confirmation</span>
      </div>
    </div>
  </div>`;
}
