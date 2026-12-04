import { authFetch } from "./auth";
import {
  CLAIM_BOND_SATS,
  CLAIM_FLOOR_SATS,
  SUBMISSION_FEE_SATS,
  WORKERS_API,
  applyPaymentRails,
  isFundableStatus,
} from "./config";
import { STRUCTURED_FUNDING_KNOWN_STATES } from "./proposal-structured-funding";
import { isKnownProposalStatus, type Proposal } from "./types";
import { listingPaysBuilder } from "./listing-route";
import { claimsProposalPath } from "./util";

const API = () => WORKERS_API.replace(/\/$/, "");

export type TrackEntry = {
  proposal_id: string;
  proposal_path?: string;
  outcome: "completed" | "rejected" | "expired" | "abandoned";
  at: string;
};

export type WatchEntry = {
  proposal_id: string;
  proposal_path: string;
  watched_at: string;
};

export type ClaimStatus = {
  proposal_id: string;
  proposal_path: string;
  state:
    | "open"
    | "below_floor"
    | "claim_pending"
    | "claimed"
    | "in_review"
    | "completed"
    | "unavailable"
    | "settled";
  /** Phase of the claim lifecycle (workers#41: 'settled' for paid bounties). */
  claim_phase?: "settled" | string | null;
  confirmed_balance_sats: number | null;
  claim_floor_sats: number;
  pending?: {
    user_id: string;
    pr_url?: string;
    payout_address: string;
    claim_bond_txid?: string;
    created_at: string;
  } | null;
  claimer?: string | null;
  /** Full fulfiller session id from Workers (prefer over truncated claimer label). */
  claimer_user_id?: string | null;
  claimer_type?: "individual" | "org" | string | null;
  claim_agent?: string | null;
  claimed_at?: string | null;
  payout_address?: string | null;
  status?: string;
  title?: string;
  claim_bond_txid?: string | null;
  claim_bond_sats?: number;
  checkpoint_due_at?: string | null;
  checkpoint_grace_ends_at?: string | null;
  checkpoint_url?: string | null;
  claim_window_ends_at?: string | null;
  proposer_claimed?: boolean;
  claimer_summary?: {
    active: number;
    completed: number;
    expired: number;
    rejected: number;
    abandoned: number;
    track?: TrackEntry[];
  } | null;
  shipped_by?: string | null;
  claim_extension_used?: boolean;
  review_decision_open?: boolean;
  can_challenge_abandoned?: boolean;
  donor_review_status?: "window_open" | "flagged" | "auto_completed" | null;
  donor_review_expires_at?: string | null;
  donor_review_days?: number | null;
  donor_review_allocation_id?: string | null;
  allocations?: { id: string; allocation_sats: number }[];
  donor_reviews?: {
    open: boolean;
    status: "window_open" | "flagged" | "auto_completed" | null;
    expires_at: string | null;
    allocation_id: string | null;
    window_days: number | null;
    chosen_kind: "clean" | "disputed" | null;
  }[];
  can_mark_done?: boolean;
  can_flag_close?: boolean;
  /** Claim-level accepting_funds signal from Workers#40 (false blocks donations). */
  accepting_funds?: boolean | null;
  /** True when bounty is settled (paid) — hide Donate/Apply but keep claimant's mark-done/flag (workers#41). */
  bounty_settled?: boolean | null;
  /** Claim-level open-claimability (workers#44); false without bounty_settled blocks every action. */
  accepting_claims?: boolean | null;
  escrow_address?: string | null;
  funding_route?: "multisig" | "direct-builder" | null;
  pay_to_address?: string | null;
  pay_to_verified?: boolean | null;
  lightning_address?: string | null;
  funding_window_ends_at?: string | null;
  delivery_window_ends_at?: string | null;
  milestones_due_at?: string | null;
  escrow_allocated_at?: string | null;
  release_blocked?: boolean;
  release_blocked_reason?: string | null;
  release_blocked_seats?: number[] | null;
  rebuttal_expires_at?: string | null;
  rebuttal_reasoning?: string | null;
  ai_review?: {
    outcome: string;
    reasoning?: string;
    failing_criteria?: string[];
    prompt_version: string;
    model: string;
    trigger?: string;
    reviewer_name?: string;
    attribution?: string;
    at?: string;
  } | null;
  psbt?: {
    psbt_kind?: "single" | "milestone";
    structured_state?: string;
    selected?: Record<string, { kind?: string }>;
    signoff?: Record<
      string,
      {
        kind?: string;
        state?: string;
        signed?: number;
        required_threshold?: number;
        settle_txid?: string;
      }
    >;
  };
  /** Settle txid when release/settle has been broadcast. */
  settle_txid?: string | null;
};

export type ClaimLedgerView = {
  active: string[];
  history: { proposal_id: string; outcome: string; at: string }[];
  cooldowns: { proposal_id: string; until: string; reason: string }[];
  bonds: {
    proposal_id: string;
    txid: string;
    amount_sats: number;
    status: string;
  }[];
  checkpoints: { proposal_id: string; url: string; at: string }[];
  required_bond_sats: number;
  summary: {
    active: number;
    completed: number;
    expired: number;
    rejected: number;
    abandoned: number;
  };
};

export type ClaimParams = {
  claim_bond_sats: number;
  max_active_claims: number;
  reclaim_cooldown_days: number;
  checkpoint_day: number;
  checkpoint_grace_days: number;
  listing_fee_enabled?: boolean;
  onchain_payments_enabled?: boolean;
  lightning_payments_enabled?: boolean;
  signet_only?: boolean;
  submission_fee_sats?: number;
  fee_address: string | null;
  fee_address_mode?: "unique" | "shared";
  claim_mode_default?: string;
  claim_window_days_presets?: number[];
  claim_window_days_default?: number;
  claim_decision_grace_days?: number;
  max_claim_applications?: number;
  max_claim_collaborators?: number;
  donor_review_days?: number;
};

export type ClaimApplicationView = {
  id: string;
  claimer_login: string;
  claimer_type: "individual" | "org";
  claim_agent?: string;
  bond_status: string;
  bond_sats: number;
  claim_bond_txid?: string;
  applied_at: string;
  bonded_at?: string;
  is_mine?: boolean;
  summary: {
    active: number;
    completed: number;
    expired: number;
    rejected: number;
    abandoned: number;
    track?: TrackEntry[];
  } | null;
};

export type ClaimApplicationsResponse = {
  proposal_id: string;
  proposal_path: string;
  claim_mode: "first_bonded" | "proposer_select";
  claim_window_days: number;
  window_started_at: string | null;
  window_ends_at: string | null;
  decision_ends_at: string | null;
  phase: string;
  awarded_application_id: string | null;
  award_reason: string | null;
  summary: { total: number; bonded: number; pending_bond: number };
  applications: ClaimApplicationView[];
  collaborators: {
    github: string;
    status: string;
    invited_at: string;
    accepted_at?: string;
  }[];
  is_proposer?: boolean;
  mine_application_id?: string | null;
};

const CLAIMABLE_STATUSES = new Set(["listed", "funding", "claimable"]);
const TAKEN_STATUSES = new Set(["claimed", "in_review", "rejected"]);
/** Terminal/blocked statuses that should never appear in open listings. */
const BLOCKED_STATUSES = new Set(["voided", "declined", "declined_fundable", "underfunded", "refunding", "redirected", "redirect_pending", "bounty_settled"]);

function authHeaders(): HeadersInit {
  try {
    const token = sessionStorage.getItem("plebly_session");
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function isTakenStatus(status: string): boolean {
  return TAKEN_STATUSES.has(status);
}

/** True when status is voided or otherwise blocked from funding/claiming. */
export function isBlockedStatus(status: string): boolean {
  return BLOCKED_STATUSES.has(String(status || "").toLowerCase());
}

/**
 * Closed to funds: the detail page shows no escrow address, no funding meter
 * and no Donate. True for blocked, non-fundable statuses (declined, voided,
 * underfunded, refunding, redirected, redirect_pending, bounty_settled) and,
 * failing closed, for anything that is not an exact known status: unknown
 * (`weird_status`), empty, or malformed (`" declined"`, `"Listed"`).
 * declined_fundable is blocked but still fundable, so it is not closed.
 * This is about the status string only; a row missing from the catalog keeps
 * its git status and is decided by the claim view.
 */
export function isClosedToFundsStatus(status: string | null | undefined): boolean {
  const raw = String(status ?? "");
  const s = raw.trim().toLowerCase();
  if (raw !== s || !isKnownProposalStatus(s)) return true;
  return isBlockedStatus(s) && !isFundableStatus(s);
}

export function isDirectProposal(p: Proposal): boolean {
  return String(p.proposal_type || "bounty").toLowerCase() === "direct";
}

/**
 * Catalog row is closed to claims: settled, or a structured state that is
 * voided, unreadable, or not in STRUCTURED_FUNDING_KNOWN_STATES.
 * `accepting_funds: false` is not voided. It hides Donate only. A funded
 * bounty that has stopped taking coins can still be claimed.
 */
export function isCatalogVoided(p: Proposal): boolean {
  if (p.bounty_settled === true) return true;
  const phase = String(p.claim_phase || "").toLowerCase();
  if (phase === "settled" || phase === "unreadable") return true;
  const structured = p.structured_state;
  if (!structured) return false;
  if (structured === "voided" || structured === "unreadable") return true;
  return !(STRUCTURED_FUNDING_KNOWN_STATES as readonly string[]).includes(structured);
}

/** Still soliciting coins. A missing flag is treated as open. */
function stillAcceptingFunds(p: Proposal): boolean {
  return p.accepting_funds !== false;
}

export function isOpenToClaim(p: Proposal, floor = CLAIM_FLOOR_SATS): boolean {
  if (isDirectProposal(p)) return false;
  const status = String(p.status).toLowerCase();
  if (isTakenStatus(status) || isBlockedStatus(status) || p.claimer) return false;
  if (isCatalogVoided(p)) return false;
  if (!CLAIMABLE_STATUSES.has(status)) return false;
  if (listingPaysBuilder(p)) return true;
  return (p.balance_sats ?? 0) >= floor;
}

export function isNearFloor(p: Proposal, floor = CLAIM_FLOOR_SATS): boolean {
  if (isDirectProposal(p)) return false;
  const status = String(p.status).toLowerCase();
  if (isTakenStatus(status) || isBlockedStatus(status) || p.claimer) return false;
  if (!stillAcceptingFunds(p) || isCatalogVoided(p)) return false;
  if (!CLAIMABLE_STATUSES.has(status)) return false;
  const bal = p.balance_sats ?? 0;
  return bal >= floor * 0.5 && bal < floor;
}

/** Open (not taken) projects still below the claim floor. */
export function claimFloorShortfall(
  proposals: Proposal[],
  floor = CLAIM_FLOOR_SATS,
): { shortfallSats: number; projectCount: number; fundedTowardFloor: number } {
  let shortfallSats = 0;
  let projectCount = 0;
  let fundedTowardFloor = 0;
  for (const p of proposals) {
    const status = String(p.status).toLowerCase();
    if (status === "completed" || status === "voided") continue;
    if (isDirectProposal(p)) continue;
    // Direct-builder bounties open for applications with no pot.
    if (listingPaysBuilder(p)) continue;
    if (isTakenStatus(status) || isBlockedStatus(status) || p.claimer) continue;
    if (!stillAcceptingFunds(p) || isCatalogVoided(p)) continue;
    // Shared escrow with no confirmed own funding yet: not a 0-sat row.
    if (p.escrow_shared === true && p.balance_sats == null) continue;
    const bal = Math.max(0, p.balance_sats ?? 0);
    const need = Math.max(0, floor - bal);
    if (need <= 0) continue;
    shortfallSats += need;
    fundedTowardFloor += Math.min(bal, floor);
    projectCount += 1;
  }
  return { shortfallSats, projectCount, fundedTowardFloor };
}

export async function fetchWatches(): Promise<WatchEntry[]> {
  if (!WORKERS_API) return [];
  // Guests have no session — skip the guaranteed 401 instead of blocking the page.
  try {
    if (!sessionStorage.getItem("plebly_session")) return [];
  } catch {
    return [];
  }
  const res = await fetch(`${API()}/watch`, {
    headers: authHeaders(),
    credentials: "include",
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { watches?: WatchEntry[] };
  return data.watches || [];
}

/** Path basename — matches Workers watchmeta / watchers keys. */
export function watchStorageId(pathOrId: string): string {
  const raw = pathOrId.trim();
  if (!raw) return "";
  return raw.replace(/\.md$/i, "").split("/").filter(Boolean).pop() || raw;
}

export async function fetchWatchMetaBatch(
  ids: string[],
): Promise<Record<string, { count: number; weighted: number }>> {
  if (!WORKERS_API || !ids.length) return {};
  const q = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
    .slice(0, 100)
    .map(encodeURIComponent)
    .join(",");
  const res = await fetch(`${API()}/watch/meta?ids=${q}`);
  if (!res.ok) return {};
  const data = (await res.json()) as {
    meta?: Record<string, { count?: number; weighted?: number }>;
  };
  const out: Record<string, { count: number; weighted: number }> = {};
  for (const [id, m] of Object.entries(data.meta || {})) {
    out[id] = {
      count: Math.max(0, Number(m.count) || 0),
      weighted: Math.max(0, Number(m.weighted) || 0),
    };
  }
  return out;
}

export type WantedRow = {
  id: string | null;
  path: string;
  title: string;
  status: string;
  watches: number;
  weighted: number;
  funded_pct: number | null;
  balance_sats: number | null;
  target_sats: number | null;
  cover_image: string | null;
  excerpt: string;
  /** Present once the API sends it; false is closed. */
  accepting_funds?: boolean;
};

/** Drop duplicate wanted rows that share an id (preferred) or path. */
export function dedupeWantedRows(rows: WantedRow[]): WantedRow[] {
  const seen = new Set<string>();
  const out: WantedRow[] = [];
  for (const row of rows) {
    const key = (row.id && String(row.id).trim()) || row.path;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/**
 * Keep only rows that may take gifts: a fundable status (the shared
 * FUNDABLE_STATUSES set) and not accepting_funds === false. Workers filters
 * too (workers#114); this keeps the site right against an older API that
 * still ranks voided, settled and in-review rows.
 */
export function fundableWantedRows(rows: WantedRow[]): WantedRow[] {
  return rows.filter(
    (r) => isFundableStatus(r.status) && r.accepting_funds !== false,
  );
}

export async function fetchWanted(limit = 12): Promise<WantedRow[]> {
  if (!WORKERS_API) return [];
  const res = await fetch(`${API()}/wanted?limit=${limit}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { proposals?: WantedRow[] };
  const rows = Array.isArray(data.proposals) ? data.proposals : [];
  return fundableWantedRows(dedupeWantedRows(rows));
}

export async function addWatch(proposalPath: string): Promise<void> {
  const id = proposalPath.replace(/\.md$/, "").split("/").pop() || proposalPath;
  const res = await fetch(`${API()}/watch/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify({ proposal_path: proposalPath }),
  });
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Watch failed (${res.status})`);
  }
}

export async function removeWatch(proposalPath: string): Promise<void> {
  const id = proposalPath.replace(/\.md$/, "").split("/").pop() || proposalPath;
  const res = await fetch(`${API()}/watch/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
    credentials: "include",
  });
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unwatch failed (${res.status})`);
  }
}

function mergedDirectPay(
  status: ClaimStatus,
  proposal: Proposal,
): { address: Proposal["pay_to_address"]; verified: Proposal["pay_to_verified"] } {
  const route = status.funding_route ?? proposal.funding_route;
  if (route !== "direct-builder") {
    return { address: proposal.pay_to_address, verified: proposal.pay_to_verified };
  }
  if (status.pay_to_verified === true) {
    return {
      address: status.pay_to_address ?? proposal.pay_to_address ?? null,
      verified: true,
    };
  }
  if (status.pay_to_verified === false || status.pay_to_address) {
    return { address: null, verified: false };
  }
  return {
    address: proposal.pay_to_verified === true ? proposal.pay_to_address ?? null : null,
    verified: proposal.pay_to_verified === true ? true : proposal.pay_to_verified,
  };
}

/** Overlay Worker claim/listing state onto a git-catalog proposal. */
export function applyClaimStatusToProposal(
  proposal: Proposal,
  status: ClaimStatus,
): Proposal {
  // Workers may still report frontmatter status=listed while state=claimed
  // (file not moved yet). Prefer operational state for lifecycle UI.
  const nextStatus =
    status.state === "claimed" ||
    status.state === "in_review" ||
    status.state === "completed"
      ? status.state
      : status.status || proposal.status;
  const pay = mergedDirectPay(status, proposal);
  return {
    ...proposal,
    status: nextStatus,
    claimer: status.claimer ?? proposal.claimer,
    claimer_type: status.claimer_type ?? proposal.claimer_type,
    claim_agent: status.claim_agent ?? proposal.claim_agent,
    claimed_at: status.claimed_at ?? proposal.claimed_at,
    escrow_address:
      (status.funding_route ?? proposal.funding_route) === "direct-builder"
        ? null
        : status.escrow_address || proposal.escrow_address,
    funding_route: status.funding_route ?? proposal.funding_route,
    pay_to_verified: pay.verified,
    pay_to_address: pay.address,
    lightning_address:
      status.lightning_address !== undefined
        ? status.lightning_address
        : proposal.lightning_address,
    funding_window_ends_at:
      status.funding_window_ends_at || proposal.funding_window_ends_at,
    delivery_window_ends_at:
      status.delivery_window_ends_at || proposal.delivery_window_ends_at,
    milestones_due_at: status.milestones_due_at || proposal.milestones_due_at,
    escrow_allocated_at:
      status.escrow_allocated_at || proposal.escrow_allocated_at,
    donor_review_status:
      status.donor_review_status ?? proposal.donor_review_status,
    donor_review_expires_at:
      status.donor_review_expires_at ?? proposal.donor_review_expires_at,
    release_blocked_reason:
      status.release_blocked === true
        ? status.release_blocked_reason ?? null
        : status.release_blocked === false
          ? null
          : proposal.release_blocked_reason,
    release_blocked_seats:
      status.release_blocked === true
        ? status.release_blocked_seats ?? null
        : status.release_blocked === false
          ? null
          : proposal.release_blocked_seats,
    rebuttal_expires_at:
      status.rebuttal_expires_at ?? proposal.rebuttal_expires_at,
    rebuttal_reasoning:
      status.rebuttal_reasoning ?? proposal.rebuttal_reasoning,
    ai_review: status.ai_review ?? proposal.ai_review,
    settle_txid: status.settle_txid ?? proposal.settle_txid,
  };
}

/** Public /claims cold path often samples ~20s; SPA must wait longer. */
export const CLAIM_STATUS_FETCH_TIMEOUT_MS = 45_000;

export async function fetchClaimStatus(
  proposalPath: string,
  proposalId?: string | null,
): Promise<ClaimStatus | null> {
  if (!WORKERS_API) return null;
  const key = claimsProposalPath({ id: proposalId, path: proposalPath });
  if (!key) return null;
  try {
    // Public GET: claimer / claimer_user_id / pending / state / psbt are
    // unauthenticated. Sending Bearer made Workers readSession + session KV
    // intermittently stall (~19s) so authFetch aborted → null → sidebar
    // "Couldn't load claim status" and applyClaimStatusToProposal never ran.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CLAIM_STATUS_FETCH_TIMEOUT_MS);
    const res = await fetch(`${API()}/claims/${encodeURIComponent(key)}`, {
      credentials: "omit",
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    return (await res.json()) as ClaimStatus;
  } catch {
    return null;
  }
}

export type PayoutStatusState =
  | "need_destination"
  | "accruing"
  | "frozen"
  | "settled"
  | "not_queued"
  | "blocked";

export type PayoutStatus = {
  proposal_id: string;
  proposal_type: "direct" | "bounty";
  state: PayoutStatusState;
  period?: string;
  payout_sats?: number;
  freeze_at?: string;
  partials?: number;
  required_threshold?: number;
  settle_txid?: string;
  confirmed_sats?: number;
};

export async function fetchPayoutStatus(
  proposalId: string,
): Promise<PayoutStatus | null> {
  if (!WORKERS_API || !proposalId) return null;
  const res = await authFetch(
    `${API()}/proposals/${encodeURIComponent(proposalId)}/payout-status`,
  );
  if (res.status === 401) throw new Error("login_required");
  if (res.status === 404) return null;
  if (!res.ok) return null;
  return (await res.json()) as PayoutStatus;
}

export type PayIntent = {
  address: string;
  purpose: "submission_fee" | "claim_bond";
  mode: "unique" | "shared";
  required_sats: number;
  unique: boolean;
};

export async function fetchPayIntent(
  purpose: "submission_fee" | "claim_bond",
  proposalId?: string | null,
): Promise<PayIntent> {
  if (!WORKERS_API) {
    throw new Error("API is not configured");
  }
  const payload: { purpose: string; proposal_id?: string } = { purpose };
  if (proposalId) {
    payload.proposal_id = proposalId;
  }
  const res = await authFetch(`${API()}/payments/intent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as {
    address?: string;
    purpose?: PayIntent["purpose"];
    mode?: PayIntent["mode"];
    required_sats?: number;
    unique?: boolean;
    error?: string;
  };
  if (!res.ok || !body.address) {
    throw new Error(body.error || "Could not issue a fee address");
  }
  return {
    address: body.address,
    purpose: body.purpose === "claim_bond" ? "claim_bond" : "submission_fee",
    mode: body.mode === "unique" ? "unique" : "shared",
    required_sats:
      typeof body.required_sats === "number"
        ? body.required_sats
        : purpose === "claim_bond"
          ? CLAIM_BOND_SATS
          : SUBMISSION_FEE_SATS,
    unique: Boolean(body.unique),
  };
}

export async function fetchClaimParams(): Promise<ClaimParams> {
  if (!WORKERS_API) {
    return {
      claim_bond_sats: CLAIM_BOND_SATS,
      max_active_claims: 1,
      reclaim_cooldown_days: 30,
      checkpoint_day: 45,
      checkpoint_grace_days: 7,
      fee_address: null,
    };
  }
  const res = await fetch(`${API()}/claims/params`);
  if (!res.ok) {
    return {
      claim_bond_sats: CLAIM_BOND_SATS,
      max_active_claims: 1,
      reclaim_cooldown_days: 30,
      checkpoint_day: 45,
      checkpoint_grace_days: 7,
      fee_address: null,
    };
  }
  const body = (await res.json()) as ClaimParams;
  applyPaymentRails(body);
  return body;
}

export const MY_CLAIMS_SIGNED_OUT = "Your session expired — sign in again to see your claims.";

export async function fetchMyClaims(): Promise<{
  pending: {
    user_id: string;
    proposal_id: string;
    proposal_path: string;
    pr_url?: string;
    payout_address: string;
    claim_bond_txid?: string;
    created_at: string;
  }[];
  ledger: ClaimLedgerView | null;
}> {
  if (!WORKERS_API) return { pending: [], ledger: null };
  const res = await fetch(`${API()}/claims/mine`, {
    headers: authHeaders(),
    credentials: "include",
  });
  // Signed out is not "no claims": callers must not paint an empty claims list.
  if (res.status === 401) throw new Error(MY_CLAIMS_SIGNED_OUT);
  if (!res.ok) return { pending: [], ledger: null };
  const data = (await res.json()) as {
    pending?: {
      user_id: string;
      proposal_id: string;
      proposal_path: string;
      pr_url?: string;
      payout_address: string;
      claim_bond_txid?: string;
      created_at: string;
    }[];
    ledger?: ClaimLedgerView;
  };
  return { pending: data.pending || [], ledger: data.ledger || null };
}

export async function fetchClaimApplications(
  proposalPath: string,
  proposalId?: string | null,
): Promise<ClaimApplicationsResponse | null> {
  if (!WORKERS_API) return null;
  const key = claimsProposalPath({ id: proposalId, path: proposalPath });
  if (!key) return null;
  const res = await fetch(
    `${API()}/claims/applications?proposal_path=${encodeURIComponent(key)}`,
    { headers: authHeaders(), credentials: "include" },
  );
  if (!res.ok) return null;
  return (await res.json()) as ClaimApplicationsResponse;
}

export async function submitClaim(input: {
  proposal_path: string;
  payout_address: string;
  pay_to_signature?: string;
  lightning_address?: string;
  lightning_signature?: string;
  note?: string;
  claim_bond_txid?: string;
  claimer_type?: "individual" | "org";
  org_login?: string;
  tos_ack?: boolean;
}): Promise<{
  pr_url?: string;
  proposal_id: string;
  bond_sats?: number;
  awarded?: boolean;
  unwound?: boolean;
  state?: string;
}> {
  const res = await fetch(`${API()}/claims`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    pr_url?: string;
    proposal_id?: string;
    bond_sats?: number;
    awarded?: boolean;
    unwound?: boolean;
    state?: string;
    error?: string;
    pending?: { pr_url?: string };
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) {
    throw new Error(data.error || `Claim failed (${res.status})`);
  }
  return {
    pr_url: data.pr_url,
    proposal_id: data.proposal_id || "",
    bond_sats: data.bond_sats,
    awarded: data.awarded,
    unwound: data.unwound,
    state: data.state,
  };
}

export async function acceptClaimApplication(input: {
  proposal_path: string;
  application_id: string;
}): Promise<{ ok: true }> {
  const res = await fetch(
    `${API()}/claims/applications/${encodeURIComponent(input.application_id)}/accept`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify({ proposal_path: input.proposal_path }),
    },
  );
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Accept failed (${res.status})`);
  }
  return { ok: true };
}

export async function rejectClaimApplication(input: {
  proposal_path: string;
  application_id: string;
}): Promise<void> {
  const res = await fetch(
    `${API()}/claims/applications/${encodeURIComponent(input.application_id)}/reject`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify({ proposal_path: input.proposal_path }),
    },
  );
  const data = (await res.json()) as { error?: string };
  if (!res.ok) throw new Error(data.error || `Reject failed (${res.status})`);
}

export async function withdrawClaimApplication(input: {
  proposal_path: string;
  application_id: string;
}): Promise<void> {
  const res = await fetch(
    `${API()}/claims/applications/${encodeURIComponent(input.application_id)}/withdraw`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify({ proposal_path: input.proposal_path }),
    },
  );
  const data = (await res.json()) as { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Withdraw failed (${res.status})`);
}

export async function searchGithubUsers(
  q: string,
): Promise<{ login: string; avatar_url: string; type: string }[]> {
  if (!WORKERS_API || q.trim().length < 2) return [];
  const res = await fetch(
    `${API()}/claims/github/user-search?q=${encodeURIComponent(q.trim())}`,
    { headers: authHeaders(), credentials: "include" },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    users?: { login: string; avatar_url: string; type: string }[];
  };
  return data.users || [];
}

export async function fetchGithubFollowing(): Promise<
  { login: string; avatar_url: string }[]
> {
  if (!WORKERS_API) return [];
  const res = await fetch(`${API()}/claims/github/following`, {
    headers: authHeaders(),
    credentials: "include",
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    users?: { login: string; avatar_url: string }[];
  };
  return data.users || [];
}

export async function inviteClaimCollaborator(input: {
  proposal_path: string;
  github: string;
}): Promise<void> {
  const res = await fetch(`${API()}/claims/collaborators`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Invite failed (${res.status})`);
}

export async function acceptClaimCollaboratorInvite(input: {
  proposal_path: string;
}): Promise<void> {
  const res = await fetch(`${API()}/claims/collaborators/accept`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Accept failed (${res.status})`);
}

export async function submitCheckpoint(input: {
  proposal_path: string;
  url: string;
}): Promise<void> {
  const res = await fetch(`${API()}/claims/checkpoint`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Checkpoint failed (${res.status})`);
}

export async function markProposalDone(input: {
  proposal_path: string;
  proposal_id?: string;
  allocation_id?: string;
}): Promise<{ expires_at?: string; window_days?: number }> {
  const res = await fetch(`${API()}/claims/done`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    expires_at?: string;
    window_days?: number;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Mark done failed (${res.status})`);
  return { expires_at: data.expires_at, window_days: data.window_days };
}

export async function flagProposalClose(input: {
  proposal_path: string;
  proposal_id?: string;
  allocation_id?: string;
  reason: string;
}): Promise<{ decision_id?: string }> {
  const res = await fetch(`${API()}/claims/flag`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    decision_id?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Flag failed (${res.status})`);
  return { decision_id: data.decision_id };
}

export async function submitAbandonedChallenge(input: {
  proposal_path: string;
  reason?: string;
}): Promise<{ ok: true }> {
  const res = await fetch(`${API()}/claims/challenge`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Challenge failed (${res.status})`);
  return { ok: true };
}

export type DeliverableResult = {
  pr_url?: string;
  decision_id?: string;
  ai_review?: {
    outcome: "pass" | "fail" | "ambiguous" | "bypass" | "unavailable";
    reasoning: string;
    failing_criteria?: string[];
    prompt_version: string;
    model: string;
    trigger?: string;
    reviewer_name?: string;
    attribution?: string;
  };
};

export async function submitDeliverable(input: {
  proposal_path: string;
  deliverable_url: string;
  description: string;
  artifact_hash?: string;
}): Promise<DeliverableResult> {
  const res = await fetch(`${API()}/deliverables`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as DeliverableResult & { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) {
    throw new Error(data.error || `Deliverable failed (${res.status})`);
  }
  return {
    decision_id: data.decision_id,
    ai_review: data.ai_review,
  };
}

/** Prefer claim_window_ends_at (includes granted extensions). */
export function claimWindowDaysLeft(
  claimedAtOrEnd: string | null | undefined,
  endsAt?: string | null,
): number | null {
  const endIso = endsAt || claimedAtOrEnd;
  if (!endIso) return null;
  const end = new Date(endIso).getTime();
  if (Number.isNaN(end)) return null;
  // Legacy: if only claimed_at was passed (no endsAt), keep 90-day window from start
  if (!endsAt && claimedAtOrEnd) {
    const start = new Date(claimedAtOrEnd).getTime();
    if (Number.isNaN(start)) return null;
    const legacyEnd = start + 90 * 24 * 60 * 60 * 1000;
    return Math.ceil((legacyEnd - Date.now()) / (24 * 60 * 60 * 1000));
  }
  return Math.ceil((end - Date.now()) / (24 * 60 * 60 * 1000));
}

export async function requestClaimExtension(input: {
  proposal_path: string;
}): Promise<{ decision_id: string }> {
  const res = await fetch(`${API()}/reviewers/decisions/request-extension`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    decision?: { id: string };
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.decision?.id) {
    throw new Error(data.error || `Extension request failed (${res.status})`);
  }
  return { decision_id: data.decision.id };
}
