import { displayIdentity, isRawIdentityKey } from "./display-names";
import { WORKERS_API } from "./config";
import { authFetch } from "./auth";
import { authFetchWithTos } from "./tos-modal";
import { reviewKindPayLabel } from "./tos";

const API = () => WORKERS_API.replace(/\/$/, "");

function authHeaders(): HeadersInit {
  try {
    const token = sessionStorage.getItem("plebly_session");
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export type AiReviewView = {
  outcome: "pass" | "fail" | "ambiguous" | "bypass" | "unavailable";
  reasoning?: string;
  failing_criteria?: string[];
  prompt_version: string;
  model: string;
  trigger?: string;
  reviewer_name?: string;
  attribution?: string;
  at?: string;
};

export type ReviewDecisionView = {
  id: string;
  proposal_id: string;
  proposal_path?: string;
  kind: string;
  round: number;
  created_at: string;
  closes_at: string;
  status: string;
  counts: { yes: number; no: number; abstain: number };
  vote_count: number;
  passed?: boolean;
  result?: string;
  roster_size?: number;
  need_yes?: number;
  my_vote?: "yes" | "no" | "abstain" | null;
  ai_review?: AiReviewView;
  escalated?: boolean;
  ai_challenged_by?: string;
  ai_challenged_at?: string;
  ai_decisive?: boolean;
  dissent?: { user_id: string; at: string; reasoning: string; pr_url?: string }[];
  rebuttal?: { reasoning: string; at: string };
};

export type ReviewerPublic = {
  user_id: string;
  kind: "bootstrap" | "earned";
  status: string;
  seated_at: string;
  completed_count: number;
  completed_proposal_ids: string[];
};

export type ReviewerMe = {
  active: boolean;
  funder_eligible?: boolean;
  can_post_listings?: boolean;
  removal_min_sats?: number;
  reviewer: ReviewerPublic | null;
};

export type RemovalBallotView = {
  id: string;
  target_user_id: string;
  initiator_user_id: string;
  evidence: string;
  created_at: string;
  closes_at: string;
  status: string;
  passed?: boolean;
  eligible_count?: number;
  vote_count: number;
  counts: { yes: number; no: number };
  evidence_pr_url?: string;
  result_pr_url?: string;
};

export type ReviewerRoster = {
  active: string[];
  reviewers: ReviewerPublic[];
  count: number;
  platform_completions: number;
  ai_reviewers?: OfficialAiReviewer[];
};

/** Matches Workers `AI_REVIEWER_ID` — no invented github/nostr. */
export const AI_REVIEWER_ID = "ai-reviewer-btcdecoded-intelligence";
export const AI_REVIEWER_USERNAME = "ai-reviewer";
export const AI_REVIEWER_NAME = "AI Reviewer";

export function isAiReviewerAuthor(input: {
  user_id?: string | null;
  username?: string | null;
  author?: string | null;
}): boolean {
  const uid = (input.user_id || "").trim();
  if (uid === AI_REVIEWER_ID) return true;
  const handle = (input.username || input.author || "").trim().toLowerCase();
  return handle === AI_REVIEWER_USERNAME || handle === AI_REVIEWER_NAME.toLowerCase();
}

export type OfficialAiReviewer = {
  id: string;
  name: string;
  attribution: string;
  kind: "ai";
  /** Hybrid: true when Intelligence casts decisive pass/fail on disputes. */
  voting: boolean;
  provider?: string;
};

export async function fetchReviewerRoster(): Promise<ReviewerRoster | null> {
  if (!WORKERS_API) return null;
  const res = await fetch(`${API()}/reviewers`);
  if (!res.ok) return null;
  return (await res.json()) as ReviewerRoster;
}

export type ListingDraftView = {
  id: string;
  path: string;
  title: string;
  proposal_type: string;
  proposer: string;
  created_at: string;
};

export async function fetchListingDrafts(): Promise<ListingDraftView[]> {
  if (!WORKERS_API) return [];
  const res = await authFetch(`${API()}/reviewers/drafts`);
  if (!res.ok) return [];
  const data = (await res.json()) as { drafts?: ListingDraftView[] };
  return data.drafts || [];
}

export async function postListingDraft(id: string): Promise<void> {
  const res = await authFetchWithTos(
    `${API()}/reviewers/drafts/${encodeURIComponent(id)}/post`,
    { method: "POST", credentials: "include", headers: authHeaders() },
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Post failed (${res.status})`);
}

export async function declineListingDraft(id: string): Promise<void> {
  const res = await authFetchWithTos(
    `${API()}/reviewers/drafts/${encodeURIComponent(id)}/decline`,
    { method: "POST", credentials: "include", headers: authHeaders() },
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok) throw new Error(data.error || `Decline failed (${res.status})`);
}

export async function fetchOpenReviewDecisions(): Promise<ReviewDecisionView[]> {
  if (!WORKERS_API) return [];
  const res = await authFetch(`${API()}/reviewers/decisions/open`);
  if (!res.ok) return [];
  const data = (await res.json()) as { decisions?: ReviewDecisionView[] };
  return data.decisions || [];
}

export async function fetchOpenRemovalBallots(): Promise<RemovalBallotView[]> {
  if (!WORKERS_API) return [];
  const res = await fetch(`${API()}/reviewers/removals`);
  if (!res.ok) return [];
  const data = (await res.json()) as { ballots?: RemovalBallotView[] };
  return data.ballots || [];
}

export async function fetchOpenReviewDecision(
  proposalId: string,
): Promise<ReviewDecisionView | null> {
  if (!WORKERS_API) return null;
  const res = await fetch(
    `${API()}/reviewers/decisions/proposal/${encodeURIComponent(proposalId)}`,
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { decision: ReviewDecisionView | null };
  return data.decision;
}

export async function voteReviewDecision(
  decisionId: string,
  vote: "yes" | "no" | "abstain",
): Promise<ReviewDecisionView> {
  const res = await authFetchWithTos(
    `${API()}/reviewers/decisions/${encodeURIComponent(decisionId)}/vote`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify({ vote }),
    },
  );
  const data = (await res.json()) as {
    decision?: ReviewDecisionView;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.decision) {
    throw new Error(data.error || `Vote failed (${res.status})`);
  }
  return data.decision;
}

export async function publishDissent(
  decisionId: string,
  reasoning: string,
): Promise<ReviewDecisionView> {
  const res = await authFetchWithTos(
    `${API()}/reviewers/decisions/${encodeURIComponent(decisionId)}/dissent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify({ reasoning }),
    },
  );
  const data = (await res.json()) as {
    decision?: ReviewDecisionView;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.decision) {
    throw new Error(data.error || `Dissent failed (${res.status})`);
  }
  return data.decision;
}

/** Donor or proposer escalates AI on an open deliverable_confirm / second_review. */
export async function challengeAiReviewDecision(
  decisionId: string,
  reason?: string,
): Promise<ReviewDecisionView> {
  const body: { reason?: string } = {};
  const trimmed = String(reason || "").trim();
  if (trimmed) body.reason = trimmed.slice(0, 2000);
  const res = await authFetchWithTos(
    `${API()}/reviewers/decisions/${encodeURIComponent(decisionId)}/challenge-ai`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify(body),
    },
  );
  const data = (await res.json()) as {
    decision?: ReviewDecisionView;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.decision) {
    throw new Error(data.error || `Challenge AI failed (${res.status})`);
  }
  return data.decision;
}

export async function submitRebuttal(input: {
  proposal_id: string;
  proposal_path: string;
  reasoning: string;
}): Promise<{ decision_id: string; reasoning?: string }> {
  const res = await fetch(`${API()}/claims/rebuttal`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    decision_id?: string;
    state?: { reasoning?: string };
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.decision_id) {
    throw new Error(data.error || `Reply failed (${res.status})`);
  }
  return { decision_id: data.decision_id, reasoning: data.state?.reasoning };
}

export async function fetchReviewerMe(): Promise<ReviewerMe | null> {
  if (!WORKERS_API) return null;
  const res = await fetch(`${API()}/reviewers/me`, {
    headers: authHeaders(),
    credentials: "include",
  });
  if (res.status === 401) return null;
  if (!res.ok) return null;
  return (await res.json()) as ReviewerMe;
}

export async function openListingChallenge(input: {
  proposal_path: string;
  rationale: string;
}): Promise<ReviewDecisionView> {
  const res = await fetch(`${API()}/reviewers/decisions/challenge-listing`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    decision?: ReviewDecisionView;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.decision) {
    throw new Error(data.error || `Listing challenge failed (${res.status})`);
  }
  return data.decision;
}

export async function openRemovalBallot(input: {
  target_user_id: string;
  evidence: string;
}): Promise<RemovalBallotView> {
  const res = await fetch(`${API()}/reviewers/removals/open`, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    credentials: "include",
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    ballot?: RemovalBallotView;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.ballot) {
    throw new Error(data.error || `Open removal failed (${res.status})`);
  }
  return data.ballot;
}

export async function voteRemovalBallot(
  ballotId: string,
  vote: "yes" | "no",
): Promise<RemovalBallotView> {
  const res = await fetch(
    `${API()}/reviewers/removals/${encodeURIComponent(ballotId)}/vote`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      credentials: "include",
      body: JSON.stringify({ vote }),
    },
  );
  const data = (await res.json()) as {
    ballot?: RemovalBallotView;
    error?: string;
  };
  if (res.status === 401) throw new Error("login_required");
  if (!res.ok || !data.ballot) {
    throw new Error(data.error || `Removal vote failed (${res.status})`);
  }
  return data.ballot;
}

export function decisionKindLabel(kind: string): string {
  if (kind === "deliverable_confirm") return "Completion review";
  if (kind === "second_review") return "Second review";
  if (kind === "claim_extension") return "Time extension";
  if (kind === "listing_challenge") return "Listing challenge";
  return kind;
}

/** Kind-aware vote prompt (inbox + listing decision primary). */
export function decisionPrimarySentence(kind: string): string {
  if (kind === "deliverable_confirm") return "Vote whether this meets the project.";
  if (kind === "second_review") return "Vote on the builder's reply.";
  if (kind === "claim_extension") return "Vote on more time.";
  if (kind === "listing_challenge") return "Vote on this listing.";
  return "Vote on this decision.";
}

export function decisionKindPayLine(kind: string): string {
  return reviewKindPayLabel(kind);
}

export function shortUserId(userId: string): string {
  if (userId === AI_REVIEWER_ID || userId === AI_REVIEWER_USERNAME) {
    return AI_REVIEWER_NAME;
  }
  // Raw nostr keys read as a short key (a5a2…33f6); numeric GitHub ids as
  // "GitHub user 123" (never "gh:123" or "@123").
  if (isRawIdentityKey(userId)) return displayIdentity(userId);
  if (userId.startsWith("github:")) return `gh:${userId.slice(7)}`;
  if (userId.startsWith("x:")) return `x:${userId.slice(2)}`;
  if (userId.length > 22) return `${userId.slice(0, 18)}…`;
  return userId;
}
