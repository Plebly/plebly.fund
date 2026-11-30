import { afterEach, describe, expect, it, vi } from "vitest";

const authFetch = vi.fn();
vi.mock("./auth", () => ({
  authFetch: (...args: unknown[]) => authFetch(...args),
}));

import {
  CLAIM_STATUS_FETCH_TIMEOUT_MS,
  applyClaimStatusToProposal,
  claimFloorShortfall,
  claimWindowDaysLeft,
  dedupeWantedRows,
  fetchClaimStatus,
  fetchPayIntent,
  isBlockedStatus,
  isDirectProposal,
  isNearFloor,
  isOpenToClaim,
  isTakenStatus,
  type ClaimStatus,
  type WantedRow,
} from "./builder";
import type { Proposal } from "./types";

function proposal(partial: Partial<Proposal> = {}): Proposal {
  return {
    id: "demo",
    path: "proposals/listed/demo.md",
    title: "Demo",
    status: "listed",
    target_sats: null,
    escrow_address: null,
    submission_fee_txid: null,
    created_at: null,
    escrow_index: null,
    milestones: [],
    body: "",
    ...partial,
  };
}

describe("claim floor helpers", () => {
  it("isTakenStatus covers claim lifecycle", () => {
    expect(isTakenStatus("claimed")).toBe(true);
    expect(isTakenStatus("in_review")).toBe(true);
    expect(isTakenStatus("rejected")).toBe(true);
    expect(isTakenStatus("listed")).toBe(false);
  });

  it("isBlockedStatus covers voided and other terminal states", () => {
    expect(isBlockedStatus("voided")).toBe(true);
    expect(isBlockedStatus("declined")).toBe(true);
    expect(isBlockedStatus("declined_fundable")).toBe(true);
    expect(isBlockedStatus("refunding")).toBe(true);
    expect(isBlockedStatus("redirected")).toBe(true);
    expect(isBlockedStatus("listed")).toBe(false);
    expect(isBlockedStatus("claimed")).toBe(false);
  });

  it("isOpenToClaim returns false for voided status", () => {
    const floor = 100_000;
    expect(
      isOpenToClaim(
        proposal({ status: "voided", balance_sats: floor }),
        floor,
      ),
    ).toBe(false);
  });

  it("isNearFloor returns false for voided status", () => {
    const floor = 100_000;
    expect(
      isNearFloor(proposal({ status: "voided", balance_sats: 50_000 }), floor),
    ).toBe(false);
  });

  it("isOpenToClaim requires claimable status, no claimer, and floor", () => {
    const floor = 100_000;
    expect(
      isOpenToClaim(
        proposal({ status: "listed", balance_sats: floor, claimer: null }),
        floor,
      ),
    ).toBe(true);
    expect(
      isOpenToClaim(
        proposal({
          status: "funding",
          funding_route: "multisig",
          balance_sats: floor - 1,
        }),
        floor,
      ),
    ).toBe(false);
    expect(
      isOpenToClaim(
        proposal({ status: "listed", balance_sats: floor, claimer: "github:1" }),
        floor,
      ),
    ).toBe(false);
    expect(
      isOpenToClaim(proposal({ status: "claimed", balance_sats: floor * 2 }), floor),
    ).toBe(false);
  });

  it("a funded bounty that stopped taking coins can still be claimed", () => {
    const floor = 100_000;
    const funded = proposal({
      status: "listed",
      balance_sats: floor,
      accepting_funds: false,
      structured_state: "psbt_ready",
    });
    expect(isOpenToClaim(funded, floor)).toBe(true);
    expect(
      isNearFloor(
        proposal({
          status: "listed",
          balance_sats: floor / 2,
          accepting_funds: false,
          structured_state: "psbt_ready",
        }),
        floor,
      ),
    ).toBe(false);
    expect(
      claimFloorShortfall(
        [proposal({ status: "listed", balance_sats: 1_000, accepting_funds: false })],
        floor,
      ).projectCount,
    ).toBe(0);
  });

  it("voided or unreadable structure is not open to claim", () => {
    const floor = 100_000;
    expect(
      isOpenToClaim(
        proposal({ status: "listed", balance_sats: floor, structured_state: "voided" }),
        floor,
      ),
    ).toBe(false);
    expect(
      isOpenToClaim(
        proposal({ status: "listed", balance_sats: floor, structured_state: "unreadable" }),
        floor,
      ),
    ).toBe(false);
  });

  it("isNearFloor is half-to-floor exclusive of open", () => {
    const floor = 100_000;
    expect(
      isNearFloor(proposal({ status: "listed", balance_sats: 50_000 }), floor),
    ).toBe(true);
    expect(
      isNearFloor(proposal({ status: "listed", balance_sats: 49_999 }), floor),
    ).toBe(false);
    expect(
      isNearFloor(proposal({ status: "listed", balance_sats: 100_000 }), floor),
    ).toBe(false);
  });

  it("claimWindowDaysLeft prefers claim_window_ends_at (extensions)", () => {
    const claimed = "2026-01-01T00:00:00.000Z";
    const ends = new Date(Date.now() + 10 * 86400_000).toISOString();
    const days = claimWindowDaysLeft(claimed, ends);
    expect(days).toBeGreaterThanOrEqual(9);
    expect(days).toBeLessThanOrEqual(11);
  });

  it("direct proposals are never open-to-claim or near-floor claim filters", () => {
    const floor = 100_000;
    const direct = proposal({
      proposal_type: "direct",
      status: "listed",
      balance_sats: floor,
    });
    expect(isDirectProposal(direct)).toBe(true);
    expect(isDirectProposal(proposal({ proposal_type: undefined }))).toBe(false);
    expect(isOpenToClaim(direct, floor)).toBe(false);
    expect(isNearFloor(direct, floor)).toBe(false);
  });

  it("opens a direct-builder bounty without a claim floor", () => {
    const floor = 100_000;
    expect(
      isOpenToClaim(
        proposal({
          status: "claimable",
          funding_route: "direct-builder",
          balance_sats: 0,
        }),
        floor,
      ),
    ).toBe(true);
    expect(
      isOpenToClaim(
        proposal({
          status: "completed",
          funding_route: "direct-builder",
          balance_sats: 0,
        }),
        floor,
      ),
    ).toBe(false);
  });

  it("claim-floor shortfall ignores direct campaigns", () => {
    const out = claimFloorShortfall(
      [
        proposal({
          proposal_type: "direct",
          status: "listed",
          balance_sats: 1_000,
        }),
        proposal({
          proposal_type: "bounty",
          status: "listed",
          funding_route: "multisig",
          balance_sats: 2_000,
        }),
      ],
      10_000,
    );
    expect(out.projectCount).toBe(1);
    expect(out.shortfallSats).toBe(8_000);
  });
});

describe("applyClaimStatusToProposal", () => {
  it("prefers state=claimed over catalog status=listed for stepper", () => {
    const base = proposal({ status: "listed", claimer: null });
    const merged = applyClaimStatusToProposal(base, {
      proposal_id: "demo",
      proposal_path: base.path,
      state: "claimed",
      status: "listed",
      confirmed_balance_sats: 15_000,
      claim_floor_sats: 10_000,
      claimer: "nostr:5255bf327a891ac325e8d4be7f1ecf42915336092b8ef134974afd2b28a508e6",
      claimer_user_id:
        "nostr:5255bf327a891ac325e8d4be7f1ecf42915336092b8ef134974afd2b28a508e6",
      claimed_at: "2026-09-19T21:21:08.656Z",
    });
    expect(merged.status).toBe("claimed");
    expect(merged.claimer).toContain("5255bf327a89");
  });

  it("overlays claimed / in_review / declined from Worker status", () => {
    const base = proposal({ status: "listed", claimer: null });
    const claimed: ClaimStatus = {
      proposal_id: "demo",
      proposal_path: base.path,
      state: "claimed",
      confirmed_balance_sats: 1,
      claim_floor_sats: 1,
      claimer: "bob",
      claimed_at: "2026-08-14T00:00:00Z",
    };
    expect(applyClaimStatusToProposal(base, claimed)).toMatchObject({
      status: "claimed",
      claimer: "bob",
    });
    expect(
      applyClaimStatusToProposal(base, { ...claimed, state: "in_review" }),
    ).toMatchObject({ status: "in_review" });
    expect(
      applyClaimStatusToProposal(base, {
        ...claimed,
        state: "unavailable",
        status: "declined",
      }),
    ).toMatchObject({ status: "declined" });
    expect(
      applyClaimStatusToProposal(base, {
        ...claimed,
        state: "open",
        status: "listed",
        escrow_address: "tb1qallocated",
        funding_window_ends_at: "2026-09-01T00:00:00Z",
      }),
    ).toMatchObject({
      status: "listed",
      escrow_address: "tb1qallocated",
      funding_window_ends_at: "2026-09-01T00:00:00Z",
    });
    expect(
      applyClaimStatusToProposal(base, {
        ...claimed,
        state: "in_review",
        status: "in_review",
        release_blocked: true,
        release_blocked_reason: "Keyholder stall",
        release_blocked_seats: [2],
        donor_review_status: "window_open",
        donor_review_expires_at: "2026-08-21T00:00:00Z",
        rebuttal_expires_at: "2026-08-28T00:00:00Z",
        rebuttal_reasoning: "Here is the reply.",
      }),
    ).toMatchObject({
      release_blocked_reason: "Keyholder stall",
      release_blocked_seats: [2],
      donor_review_status: "window_open",
      donor_review_expires_at: "2026-08-21T00:00:00Z",
      rebuttal_expires_at: "2026-08-28T00:00:00Z",
      rebuttal_reasoning: "Here is the reply.",
    });
  });

  it("keeps a direct pay-to and drops a stuffed escrow", () => {
    const base = proposal({
      status: "listed",
      escrow_address: "tb1qescrow",
    });
    const merged = applyClaimStatusToProposal(base, {
      proposal_id: "demo",
      proposal_path: base.path,
      state: "claimed",
      status: "claimed",
      confirmed_balance_sats: 40_000,
      claim_floor_sats: 10_000,
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: true,
      escrow_address: "tb1qbuilder",
      accepting_funds: true,
    });
    expect(merged.funding_route).toBe("direct-builder");
    expect(merged.pay_to_address).toBe("tb1qbuilder");
    expect(merged.escrow_address).toBeNull();
  });

  it("drops a direct pay-to the claim view did not verify", () => {
    const base = proposal({
      status: "listed",
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: true,
    });
    const merged = applyClaimStatusToProposal(base, {
      proposal_id: "demo",
      proposal_path: base.path,
      state: "claimed",
      status: "claimed",
      confirmed_balance_sats: 0,
      claim_floor_sats: 10_000,
      funding_route: "direct-builder",
      pay_to_address: "tb1qattacker",
      escrow_address: "tb1qattacker",
      accepting_funds: true,
    });
    expect(merged.pay_to_address).toBeNull();
    expect(merged.pay_to_verified).toBe(false);
    expect(merged.escrow_address).toBeNull();
  });

  it("overlays settle_txid from claim status", () => {
    const txid = "abcdef01" + "23".repeat(28);
    const base = proposal({ status: "in_review", claimer: "bob" });
    const merged = applyClaimStatusToProposal(base, {
      proposal_id: "demo",
      proposal_path: base.path,
      state: "in_review",
      confirmed_balance_sats: 50_000,
      claim_floor_sats: 10_000,
      settle_txid: txid,
    });
    expect(merged.settle_txid).toBe(txid);

    const withoutSettle = applyClaimStatusToProposal(base, {
      proposal_id: "demo",
      proposal_path: base.path,
      state: "in_review",
      confirmed_balance_sats: 50_000,
      claim_floor_sats: 10_000,
    });
    expect(withoutSettle.settle_txid).toBeUndefined();
  });
});

describe("fetchClaimStatus", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads claim status with plain fetch (no Authorization)", async () => {
    const payload: ClaimStatus = {
      proposal_id: "demo",
      proposal_path: "proposals/listed/demo.md",
      state: "claimed",
      confirmed_balance_sats: 15_000,
      claim_floor_sats: 10_000,
      claimer: "nostr:5255bf32",
      claimer_user_id:
        "nostr:5255bf327a891ac325e8d4be7f1ecf42915336092b8ef134974afd2b28a508e6",
    };
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    // Session present must not attach Bearer — that path stalls Workers KV.
    vi.stubGlobal("sessionStorage", {
      getItem: () => "fake-bearer-token",
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
    });

    const status = await fetchClaimStatus(
      "proposals/listed/demo.md",
      "PLEBLY-2026-001",
    );
    expect(status).toMatchObject({
      state: "claimed",
      claimer_user_id: payload.claimer_user_id,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain("/claims/");
    expect(init.credentials).toBe("omit");
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBeNull();
  });

  it("returns null when the public fetch fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network");
      }),
    );
    expect(
      await fetchClaimStatus("proposals/listed/demo.md", "demo"),
    ).toBeNull();
  });

  it("waits at least 45s for cold /claims before aborting", () => {
    expect(CLAIM_STATUS_FETCH_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000);
  });
});

describe("fetchPayIntent", () => {
  afterEach(() => {
    authFetch.mockReset();
  });

  it("returns unique address and required_sats", async () => {
    authFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
          purpose: "submission_fee",
          mode: "unique",
          required_sats: 10_000,
          unique: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    await expect(fetchPayIntent("submission_fee")).resolves.toEqual({
      address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
      purpose: "submission_fee",
      mode: "unique",
      required_sats: 10_000,
      unique: true,
    });
    expect(authFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/payments\/intent$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ purpose: "submission_fee" }),
      }),
    );
  });

  it("includes proposal_id in body when provided for claim_bond", async () => {
    authFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
          purpose: "claim_bond",
          mode: "unique",
          required_sats: 25_000,
          unique: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    await expect(fetchPayIntent("claim_bond", "PLEBLY-2026-042")).resolves.toEqual({
      address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
      purpose: "claim_bond",
      mode: "unique",
      required_sats: 25_000,
      unique: true,
    });
    expect(authFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/payments\/intent$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ purpose: "claim_bond", proposal_id: "PLEBLY-2026-042" }),
      }),
    );
  });

  it("omits proposal_id when null or empty", async () => {
    authFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
          purpose: "claim_bond",
          mode: "shared",
          required_sats: 25_000,
          unique: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    await fetchPayIntent("claim_bond", null);
    expect(authFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/payments\/intent$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ purpose: "claim_bond" }),
      }),
    );

    authFetch.mockClear();
    authFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
          purpose: "claim_bond",
          mode: "shared",
          required_sats: 25_000,
          unique: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    await fetchPayIntent("claim_bond", "");
    expect(authFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/payments\/intent$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ purpose: "claim_bond" }),
      }),
    );
  });

  it("throws on 401", async () => {
    authFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    );
    await expect(fetchPayIntent("claim_bond")).rejects.toThrow(/unauthorized/);
  });

  it("throws when the body has no address", async () => {
    authFetch.mockResolvedValue(
      new Response(JSON.stringify({ mode: "unique" }), { status: 200 }),
    );
    await expect(fetchPayIntent("submission_fee")).rejects.toThrow(
      /Could not issue a fee address/,
    );
  });
});

describe("dedupeWantedRows", () => {
  function row(partial: Partial<WantedRow> & Pick<WantedRow, "path" | "title">): WantedRow {
    return {
      id: null,
      status: "listed",
      watches: 0,
      weighted: 0,
      funded_pct: null,
      balance_sats: null,
      target_sats: null,
      cover_image: null,
      excerpt: "",
      ...partial,
    };
  }

  it("keeps the first row per id and falls back to path", () => {
    const rows = [
      row({ id: "wave-b", path: "a.md", title: "Wave B first" }),
      row({ id: "wave-b", path: "b.md", title: "Wave B dup" }),
      row({ id: null, path: "solo.md", title: "Solo" }),
      row({ id: "", path: "solo.md", title: "Solo path dup" }),
    ];
    expect(dedupeWantedRows(rows).map((r) => r.title)).toEqual([
      "Wave B first",
      "Solo",
    ]);
  });
});

