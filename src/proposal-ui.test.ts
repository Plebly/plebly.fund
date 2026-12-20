import { beforeAll, describe, expect, it, vi } from "vitest";
import { applyPaymentRails, onchainPaymentsEnabled } from "./config";
import {
  bindStructuredFunding,
  canEditProposal,
  deliverableChipHtml,
  beginDonateProject,
  bindDonatePanel,
  donateModalHtml,
  proposalReceiveAddress,
  donateBalanceStatus,
  donatePanelHtml,
  endDonateProject,
  mountDonateChromeWhenEscrowKnown,
  fundingBarScale,
  fundingBarTrackHtml,
  fundingProgressHtml,
  isPastFundingTarget,
  metaChipsHtml,
  milestonesHtml,
  structuredFundingPanelHtml,
  structuredFundingBodyHtml,
  structuredFundingStageSentence,
  structureOutRoleLabel,
  voidReasonLabel,
  STRUCTURED_FUNDING_KNOWN_STATES,
  branchSignoffStageLabel,
  proposalContextHtml,
  proposalFundingBarHtml,
  proposalLifecycleBannersHtml,
  proposalCurrentStep,
  proposalStepperHtml,
  proposalShareUrl,
  proposerBylineHtml,
  ballotPanelHtml,
  refundRegisterHtml,
  shareSlotHtml,
  statusClass,
  projectOutcomeHtml,
  statusLabel,
  statusPillHtml,
  userMatchesProposer,
} from "./proposal-ui";
import type { Proposal, ProposalMilestone } from "./types";
import { applyClaimStatusToProposal, type ClaimStatus } from "./builder";

const locationState = {
  origin: "https://plebly.fund",
  pathname: "/p/PLEBLY-1",
  search: "",
  hash: "",
};

beforeAll(() => {
  Object.defineProperty(globalThis, "window", {
    value: { location: locationState },
    configurable: true,
  });
  Object.defineProperty(globalThis, "location", {
    get: () => locationState,
    configurable: true,
  });
});


/** Text a reader sees (tags and attributes stripped). */
function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, " ");
}

describe("proposal UI critical render helpers", () => {
  it("proposerBylineHtml links site username to profile", () => {
    const html = proposerBylineHtml(
      { username: "secsovereign", github: null },
      (u) => `/u/${u}`,
    );
    expect(html).toContain(">by<");
    expect(html).toContain('href="/u/secsovereign"');
    expect(html).toContain(">secsovereign<");
    expect(html).toContain('data-avatar-user="secsovereign"');
  });

  it("proposerBylineHtml falls back to github link", () => {
    const html = proposerBylineHtml(
      { username: null, github: "alice" },
      (u) => `/u/${u}`,
    );
    expect(html).toContain("https://github.com/alice");
  });

  it("proposerBylineHtml empty without identity", () => {
    expect(proposerBylineHtml(null, (u) => `/u/${u}`)).toBe("");
    expect(proposerBylineHtml({}, (u) => `/u/${u}`)).toBe("");
  });

  it("proposerBylineHtml links org proposers to /org/:login", () => {
    const html = proposerBylineHtml(
      { username: null, github: "plebly" },
      (u) => `/u/${u}`,
      { proposer_type: "org", orgHref: (l) => `/org/${l}` },
    );
    expect(html).toContain('href="/org/plebly"');
    expect(html).toContain(">plebly<");
    expect(html).not.toContain("@plebly");
    expect(html).not.toContain("https://github.com/plebly");
    expect(html).not.toContain("/u/");
  });

  it("milestonesHtml renders rail with verify + sats total", () => {
    const milestones: ProposalMilestone[] = [
      {
        id: "m1",
        deliverable: "Ship checklist at https://example.com/check",
        verification: "Page loads via https://example.com/verify",
        out_of_scope: "Mainnet",
        allocation_sats: 50_000,
        deadline: "2026-08-15",
      },
      {
        id: "m2",
        deliverable: "Fund path",
        verification: "Balance updates",
        out_of_scope: "Multisig",
        allocation_sats: 50_000,
        deadline: "2026-09-15",
      },
    ];
    const now = Date.parse("2026-07-26T17:00:00.000Z");
    const html = milestonesHtml(milestones, now);
    expect(html).toContain("proposal-milestones");
    expect(html).toContain("milestone-rail");
    expect(html).toContain("Out of scope");
    expect(html).toContain("Mainnet");
    expect(html).toContain("Ship checklist");
    expect(html).toContain("Verify");
    expect(html).toContain("Page loads");
    expect(html).toContain('href="https://example.com/check"');
    expect(html).toContain('href="https://example.com/verify"');
    expect(html).toMatch(/100[,.]?000|100k/i);
    expect(html).toContain("Due");
    expect(html).toContain("Planned milestone payouts");
    expect(html).toContain("milestone-rail-due-rel");
    expect(html).toMatch(/in \d+ (week|month)s?/);
  });

  it("milestonesHtml empty when no milestones", () => {
    expect(milestonesHtml([])).toBe("");
  });

  it("status helpers cover ballot/refund states", () => {
    expect(statusLabel("abandoned_vote")).toBe("Abandoned vote");
    expect(statusLabel("listed")).toBe("Listed — still raising");
    expect(statusLabel("claimable")).toBe("Claimable");
    expect(statusLabel("in_review")).toBe("In review");
    expect(statusClass("abandoned_vote")).toBe("status-active");
    expect(statusClass("refunding")).toBe("status-bad");
    expect(statusClass("underfunded")).toBe("status-active");
    expect(statusClass("in_review")).toBe("status-active");
    expect(statusClass("rejected")).toBe("status-bad");
  });

  it("statusLabel returns Voided for voided status", () => {
    expect(statusLabel("voided")).toBe("Voided");
    expect(statusLabel("VOIDED")).toBe("Voided");
  });

  it("statusClass returns status-bad for voided", () => {
    expect(statusClass("voided")).toBe("status-bad");
    expect(statusClass("VOIDED")).toBe("status-bad");
  });

  it("statusLabel returns Unavailable for unknown status", () => {
    expect(statusLabel("some_unknown_future_status")).toBe("Unavailable");
    expect(statusLabel("xyzzy")).toBe("Unavailable");
  });

  it("statusClass returns status-neutral for unknown status", () => {
    expect(statusClass("some_unknown_future_status")).toBe("status-neutral");
    expect(statusClass("xyzzy")).toBe("status-neutral");
  });

  it("statusPillHtml shows Voided for voided status", () => {
    expect(statusPillHtml("voided")).toContain("Voided");
    expect(statusPillHtml("voided")).toContain("status-bad");
  });

  it("statusPillHtml shows Unavailable for unknown status", () => {
    expect(statusPillHtml("some_unknown_status")).toContain("Unavailable");
    expect(statusPillHtml("some_unknown_status")).toContain("status-neutral");
  });

  it("states a closed project in one sentence", () => {
    expect(projectOutcomeHtml("listed")).toBe("");
    expect(projectOutcomeHtml("completed")).toContain("Shipped.");
    expect(projectOutcomeHtml("completed", "ada")).toContain("Shipped by @ada.");
    expect(projectOutcomeHtml("refunding")).toContain("Refunding.");
    expect(projectOutcomeHtml("declined_fundable")).toContain("Declined.");
    expect(projectOutcomeHtml("declined")).toContain("Declined.");
    expect(projectOutcomeHtml("underfunded")).toContain("Underfunded.");
    expect(projectOutcomeHtml("redirected")).toContain("Redirected.");
    expect(projectOutcomeHtml("claimed")).toBe("");
    expect(projectOutcomeHtml("refunding", "ada")).not.toContain("@ada");
  });

  it("statusPillHtml shows canonical labels including listed", () => {
    expect(statusPillHtml("listed")).toContain("Listed — still raising");
    expect(statusPillHtml("claimable")).toContain("Claimable");
    expect(statusPillHtml("in_review")).toContain("In review");
    expect(statusPillHtml("funding")).toContain(">Funding<");
    expect(statusPillHtml("funding")).toContain("pill-status");
  });

  it("statusPillHtml shows Bounty paid for bounty_settled status", () => {
    expect(statusPillHtml("bounty_settled")).toContain("Bounty paid");
    expect(statusPillHtml("bounty_settled")).toContain("status-good");
  });

  it("lifecycle banners skip in_review and rejected", () => {
    const review = proposalLifecycleBannersHtml({
      status: "in_review",
      milestones: [],
    } as Proposal);
    expect(review).toBe("");
    expect(review).not.toContain("In review");
    expect(review).not.toContain("Donor check");
    expect(review).not.toContain("AI first-pass");

    const rejected = proposalLifecycleBannersHtml({
      status: "rejected",
      milestones: [],
    } as Proposal);
    expect(rejected).toBe("");
    expect(rejected).not.toContain("rebuttal");
    expect(rejected).not.toContain("third appeal");
  });

  it("donor-window clock is not a second banner", () => {
    const exp = new Date(Date.now() + 4 * 86400_000).toISOString();
    const html = proposalLifecycleBannersHtml({
      status: "in_review",
      milestones: [],
      donor_review_status: "window_open",
      donor_review_expires_at: exp,
    } as Proposal);
    expect(html).toBe("");
    expect(html).not.toContain("Donor check");
    expect(html).not.toContain("4 days left");
  });

  it("emits at most one banner when stall, funding window, and milestones could all fire", () => {
    const html = proposalLifecycleBannersHtml({
      status: "listed",
      funding_route: "multisig",
      milestones: [],
      release_blocked_reason: "Keyholder stall",
      release_blocked_seats: [2],
      funding_window_ends_at: new Date(Date.now() + 5 * 86400_000).toISOString(),
      milestones_due_at: new Date(Date.now() + 10 * 86400_000).toISOString(),
    } as Proposal);
    expect(html.match(/lifecycle-banner/g)?.length).toBe(1);
    expect(html).toContain("Release stalled");
    expect(html).not.toContain("Funding window");
    expect(html).not.toContain("Milestones");
  });

  it("rejected clock lives on the card, not a banner", () => {
    const exp = new Date(Date.now() + 5 * 86400_000).toISOString();
    const html = proposalLifecycleBannersHtml({
      status: "rejected",
      milestones: [],
      rebuttal_expires_at: exp,
    } as Proposal);
    expect(html).toBe("");
    expect(html).not.toContain("5 days left");
  });

  it("in_review never Fund stepper (catalog/runtime overlay shape)", () => {
    const p = {
      id: "PLEBLY-2026-003",
      path: "proposals/listed/PLEBLY-2026-003.md",
      title: "Wave B",
      status: "in_review",
      claimer: "bob",
      target_sats: null,
      escrow_address: "tb1qtest",
      milestones: [],
    } as Proposal;
    const html = proposalStepperHtml(p);
    expect(html).toContain('aria-current="step"');
    expect(html).toMatch(/proposal-step-current[^>]*>Review</);
    expect(html).not.toMatch(/proposal-step-current[^>]*>Fund</);
  });

  it("stall banner prints seat numbers and no forced exit", () => {
    const html = proposalLifecycleBannersHtml({
      status: "completed",
      funding_route: "multisig",
      milestones: [],
      release_blocked_reason: "Keyholder stall",
      release_blocked_seats: [1, 4],
    } as Proposal);
    expect(html).toContain("seat 1");
    expect(html).toContain("seat 4");
    expect(html).not.toContain("on-chain");
    expect(html).not.toContain("forced");
  });

  it("stepper uses claimed after applyClaimStatusToProposal overlays listed", () => {
    const listed = {
      id: "PLEBLY-2026-001",
      path: "proposals/listed/PLEBLY-2026-001.md",
      title: "Demo",
      status: "listed",
      target_sats: null,
      escrow_address: "tb1qtest",
      submission_fee_txid: null,
      created_at: null,
      escrow_index: null,
      milestones: [],
      body: "",
      balance_sats: 15_000,
      claimer: null,
    } as Proposal;
    expect(proposalCurrentStep(listed)).toBe("Fund");
    const claim: ClaimStatus = {
      proposal_id: "PLEBLY-2026-001",
      proposal_path: listed.path,
      state: "claimed",
      status: "listed",
      confirmed_balance_sats: 15_000,
      claim_floor_sats: 10_000,
      claimer:
        "nostr:5255bf327a891ac325e8d4be7f1ecf42915336092b8ef134974afd2b28a508e6",
    };
    const merged = applyClaimStatusToProposal(listed, claim);
    expect(proposalCurrentStep(merged)).toBe("Build");
    const html = proposalStepperHtml(merged);
    expect(html).toMatch(
      /proposal-step-current"[^>]*>Build<\/li>/,
    );
    expect(html).not.toMatch(
      /proposal-step-current"[^>]*>Fund<\/li>/,
    );
  });

  it("stepper marks in_review as Review", () => {
    const p = { status: "in_review", milestones: [] } as Proposal;
    expect(proposalCurrentStep(p)).toBe("Review");
    expect(proposalStepperHtml(p)).toContain("aria-current=\"step\"");
    expect(proposalStepperHtml(p)).toContain("Review");
    expect(proposalStepperHtml({ ...p, proposal_type: "direct" })).not.toContain(
      ">Award</li>",
    );
    const rejected = proposalStepperHtml({
      ...p,
      status: "rejected",
    } as Proposal);
    expect(rejected).toContain("Rebuttal");
    expect(rejected).toContain('aria-current="step"');
  });

  it("lifecycle banners cover refunding with Funds copy", () => {
    const html = proposalLifecycleBannersHtml({
      status: "refunding",
      funding_route: "multisig",
      milestones: [],
    } as Proposal);
    expect(html).toContain("Refunding");
    expect(html).toContain("Account");
    expect(html).not.toContain("Sparrow");
  });

  it("lifecycle banners open contributor ballot for underfunded with escrow", () => {
    const withBal = proposalLifecycleBannersHtml(
      { status: "underfunded", funding_route: "multisig", milestones: [] } as Proposal,
      50_000,
    );
    expect(withBal).toContain("Vote open");
    expect(withBal).toContain("Donors are voting");

    const empty = proposalLifecycleBannersHtml(
      { status: "underfunded", funding_route: "multisig", milestones: [] } as Proposal,
      0,
    );
    expect(empty).toContain("Underfunded");
    expect(empty).toContain("could open");
    expect(empty).not.toContain("Vote open");
  });

  it("refundRegisterHtml includes status host for signed-in funder", () => {
    const html = refundRegisterHtml("p1");
    expect(html).toContain('id="refund-panel"');
    expect(html).toContain("refund-status");
    expect(html).toContain("refund-register-form");
    expect(html).toContain("refund_rail");
    expect(html).toContain("refund-swap-id");
  });

  it("ballot panel keeps a stable host id", () => {
    const html = ballotPanelHtml("p1");
    expect(html).toContain('id="ballot-panel"');
    expect(html).toContain('data-proposal-id="p1"');
  });

  it("lifecycle banners do not mention delivery-window refunds", () => {
    const expired = new Date(Date.now() - 86400_000).toISOString();
    const html = proposalLifecycleBannersHtml({
      status: "listed",
      proposal_type: "direct",
      delivery_window_ends_at: expired,
      milestones: [],
    } as Proposal);
    expect(html).not.toContain("Delivery window");
    expect(html).not.toContain("refund path");
  });

  it("donate panel is a credit-then-pay wizard", () => {
    const signedOut = donatePanelHtml({
      escrow_address: "tb1qtest",
    } as Proposal);
    expect(signedOut).toContain('id="donate-step-credit"');
    expect(signedOut).toContain('id="donate-step-pay"');
    expect(signedOut).toContain("Continue anonymously");
    expect(signedOut).toContain("Get credit for this donation");
    expect(signedOut).toContain("donate-credit-advisory");
    expect(signedOut).toContain("Sign in now");
    expect(signedOut).toContain("gifts stay anonymous once sent");
    expect(signedOut).not.toContain("Step 1 of 2");
    expect(signedOut).not.toContain("Step 2 of 2");
    expect(signedOut).not.toContain("Change credit preferences");
    expect(signedOut).not.toContain("donate-credit-public");

    const signedIn = donatePanelHtml(
      { escrow_address: "tb1qtest" } as Proposal,
      { signedIn: true },
    );
    expect(signedIn).toContain("Funder credit");
    expect(signedIn).toContain("Step 1 of 2");
    expect(signedIn).toContain("Step 2 of 2");
    expect(signedIn).toContain("donate-credit-public");
    expect(signedIn).toContain("donate-credit-amount");
    expect(signedIn).toContain("Continue to payment");
    expect(signedIn).toContain("Change credit preferences");
    expect(signedIn).toContain("Legal name for tax receipt (optional)");
    expect(signedIn).toContain('id="donate-legal-name"');
    expect(signedOut).not.toContain("donate-legal-name");
    expect(signedOut).toContain("DONATE / ESCROW ADDRESS");
    expect(signedOut).toContain("Not claim bond · not payout");
    expect(signedOut).toContain("Send any amount here on");
    expect(signedOut).toContain('id="donate-escrow-label"');
    expect(signedIn).toContain("DONATE / ESCROW ADDRESS");
    expect(signedIn).toContain("Not claim bond · not payout");
    expect(signedOut).not.toContain('id="donate-link-txid"');
  });

  it("direct-builder donate pane pays the builder and hides lightning", async () => {
    const waiting = donatePanelHtml({
      funding_route: "direct-builder",
    } as Proposal);
    expect(waiting).toContain("A pay-to address opens when a builder is awarded");
    expect(waiting).not.toContain("DONATE / ESCROW ADDRESS");

    const html = donatePanelHtml({
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: true,
      status: "claimed",
    } as Proposal);
    expect(html).toContain("PAY THE BUILDER");
    expect(html).toContain("Signed by that address");
    expect(html).toContain("Donors pay the builder");
    expect(html).toContain("Save this payment id:");
    expect(html).not.toContain("for refunds");
    expect(html).toContain("Copied.");
    expect(html).not.toContain("Deposits show once they confirm");
    expect(html).toContain("tb1qbuilder");
    expect(html).toContain('id="donate-link-txid"');
    expect(html).toContain("Link this payment");
    expect(html).not.toContain("Payment is detected automatically.");
    expect(html).not.toContain("DONATE / ESCROW ADDRESS");
    expect(html).not.toContain('id="donate-rail-lightning"');

    applyPaymentRails({ onchain_payments_enabled: false, lightning_payments_enabled: true });
    try {
      const lnOnly = donatePanelHtml({
        funding_route: "direct-builder",
        pay_to_address: "tb1qbuilder",
        pay_to_verified: true,
        lightning_address: "builder@wallets.example",
        status: "claimed",
      } as Proposal);
      expect(lnOnly).toContain('id="donate-rail-lightning"');
      expect(lnOnly).not.toContain('id="donate-rail-onchain"');
      expect(lnOnly).not.toContain("tb1qbuilder");
      expect(lnOnly).toContain("builder@wallets.example");
      expect(lnOnly).toContain("This Lightning invoice is real bitcoin, not signet.");
      expect(lnOnly).not.toContain("signet wallet");
      expect(lnOnly).not.toContain("On-chain works without an account.");
      expect(lnOnly).not.toContain("Continue anonymously");
      expect(lnOnly).toContain("Sign in to pay");
    } finally {
      applyPaymentRails({
        onchain_payments_enabled: true,
        lightning_payments_enabled: false,
      });
    }
    expect(onchainPaymentsEnabled()).toBe(true);
    expect(html).not.toContain("Not claim bond");

    const withLn = donatePanelHtml({
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: true,
      lightning_address: "builder@wallets.example",
      status: "claimed",
    } as Proposal);
    expect(withLn).toContain('id="donate-rail-lightning"');
    expect(withLn).toContain("builder@wallets.example");
    expect(withLn).toContain("Pay the builder's Lightning Address");
    expect(withLn).toContain("data-creator-ln");
    document.body.innerHTML = withLn;
    await bindDonatePanel(document, {
      address: "tb1qbuilder",
      proposalId: "p",
      proposalPath: "proposals/listed/p.md",
      signedIn: false,
      direct: true,
    });
    expect(document.querySelector("#donate-ln-address")?.textContent).toContain(
      "builder@wallets.example",
    );
    expect(
      (document.querySelector("#donate-ln-ready") as HTMLElement | null)?.hidden,
    ).toBe(false);
    expect(
      (document.querySelector("#donate-ln-create") as HTMLButtonElement | null)?.disabled,
    ).toBe(true);

    const hidden = donatePanelHtml({
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: false,
      status: "claimed",
    } as Proposal);
    expect(hidden).toContain("signature does not match");
    expect(hidden).not.toContain("tb1qbuilder");

    const unsigned = donatePanelHtml({
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      status: "claimed",
    } as Proposal);
    expect(unsigned).toContain("signature does not match");
    expect(unsigned).not.toContain("tb1qbuilder");
  });

  it("sends the anonymous choice when checking a creator invoice", async () => {
    localStorage.setItem(
      "plebly_funder_credit_prefs",
      JSON.stringify({
        public_credit: false,
        anonymous: true,
        show_amount: false,
        chosen: true,
      }),
    );
    document.body.innerHTML = donatePanelHtml({
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: true,
      lightning_address: "builder@wallets.example",
      status: "claimed",
    } as Proposal);
    const bodies: { anonymous?: boolean; hold_id?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(_input);
        if (init?.body) bodies.push(JSON.parse(String(init.body)));
        if (url.endsWith("/lightning/creator/invoice")) {
          return Response.json({
            ok: true,
            bolt11: "lnbc1u1example",
            invoice_amount_sats: 100,
            lightning_address: "builder@wallets.example",
            hold_id: "hold-1",
          });
        }
        if (url.endsWith("/lightning/creator/confirm")) {
          return Response.json({ ok: true, paid: true, amount_sats: 100 });
        }
        return new Response("missing", { status: 404 });
      }),
    );
    await bindDonatePanel(document, {
      address: "tb1qbuilder",
      proposalId: "p",
      proposalPath: "proposals/listed/p.md",
      signedIn: true,
      direct: true,
    });
    const amount = document.querySelector<HTMLInputElement>("#donate-ln-amount");
    expect(amount).toBeTruthy();
    amount!.value = "100";
    document.querySelector<HTMLButtonElement>("#donate-ln-create")?.click();
    await vi.waitFor(() => {
      expect(document.querySelector(".donate-ln-check")).toBeTruthy();
    });
    document.querySelector<HTMLButtonElement>(".donate-ln-check")?.click();
    await vi.waitFor(() => {
      expect(bodies.some((body) => body.hold_id === "hold-1" && body.anonymous === true)).toBe(
        true,
      );
    });
    vi.unstubAllGlobals();
  });

  it("wires Lightning presets, guards re-binds, and removes check button after confirmation", async () => {
    applyPaymentRails({ onchain_payments_enabled: false, lightning_payments_enabled: true });
    document.body.innerHTML = donatePanelHtml({
      id: "p",
      title: "P",
      funding_route: "direct-builder",
      pay_to_address: "tb1qbuilder",
      pay_to_verified: true,
      lightning_address: "builder@wallets.example",
      status: "claimed",
    } as Proposal, { signedIn: true });
    let invoiceCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL) => {
        const url = String(_input);
        if (url.endsWith("/lightning/creator/invoice")) {
          invoiceCalls += 1;
          return Response.json({
            ok: true,
            bolt11: "lnbc1u1example",
            invoice_amount_sats: 10000,
            lightning_address: "builder@wallets.example",
            hold_id: "hold-2",
          });
        }
        if (url.endsWith("/lightning/creator/confirm")) {
          return Response.json({ ok: true, paid: true, amount_sats: 10000 });
        }
        return new Response("missing", { status: 404 });
      }),
    );
    const opts = {
      address: "tb1qbuilder",
      proposalId: "p",
      proposalPath: "proposals/listed/p.md",
      signedIn: true,
      direct: true,
    };
    await bindDonatePanel(document, opts);
    await bindDonatePanel(document, opts);

    const preset = document.querySelector<HTMLButtonElement>('.donate-preset[data-rail="ln"]');
    expect(preset).toBeTruthy();
    preset!.click();
    const amount = document.querySelector<HTMLInputElement>("#donate-ln-amount");
    expect(amount?.value).toBe(preset!.dataset.sats);
    expect(preset!.classList.contains("active")).toBe(true);

    expect(document.querySelector("#donate-legal-name")).toBeNull();
    document.querySelector<HTMLButtonElement>("#donate-ln-create")?.click();
    await vi.waitFor(() => {
      expect(document.querySelector(".donate-ln-check")).toBeTruthy();
    });
    expect(invoiceCalls).toBe(1);
    expect(document.querySelector("#donate-ln-amount-echo")?.textContent).toContain("10,000");

    document.querySelector<HTMLButtonElement>(".donate-ln-check")?.click();
    await vi.waitFor(() => {
      expect(document.querySelector("#donate-ln-status")?.textContent).toBe("Payment confirmed.");
    });
    expect(document.querySelector(".donate-ln-check")).toBeNull();
    applyPaymentRails({ onchain_payments_enabled: true, lightning_payments_enabled: true });
    vi.unstubAllGlobals();
  });

  it("does not mount a direct pay-to from the pane options alone", async () => {
    const pay = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
    const path = "proposals/listed/PLEBLY-1.md";
    document.body.innerHTML = "";
    endDonateProject();
    beginDonateProject(path);
    const proposal = {
      id: "PLEBLY-1",
      path,
      title: "Pay",
      status: "claimed",
      funding_route: "direct-builder",
      pay_to_address: pay,
    } as Proposal;
    const hidden = await mountDonateChromeWhenEscrowKnown(
      document,
      proposal,
      {
        address: pay,
        direct: true,
        proposalId: "PLEBLY-1",
        proposalPath: path,
      },
      { ignoreStatusGate: true },
    );
    expect(hidden).toBe(false);
    expect(document.body.innerHTML).not.toContain(pay);

    const verified = { ...proposal, pay_to_verified: true } as Proposal;
    expect(proposalReceiveAddress(verified)).toBe(pay);
    const shown = await mountDonateChromeWhenEscrowKnown(
      document,
      verified,
      {
        address: pay,
        direct: true,
        proposalId: "PLEBLY-1",
        proposalPath: path,
      },
      { ignoreStatusGate: true },
    );
    expect(shown).toBe(true);
    expect(document.body.innerHTML).toContain(pay);
    expect(document.body.innerHTML).toContain("PAY THE BUILDER");
    endDonateProject();
  });

  it("meta chips show type and tags", () => {
    const html = metaChipsHtml({
      id: "PLEBLY-1",
      proposal_type: "direct",
      tags: ["knots", "policy"],
      created_at: null,
    } as Proposal);
    expect(html).toContain("Campaign");
    expect(html).toContain("knots");
    expect(html).toContain("policy");
    expect(html).toContain("PLEBLY-1");
  });

  it("userMatchesProposer / canEditProposal identity gates", () => {
    const proposer = { username: "alice", github: "alice-gh" };
    expect(
      userMatchesProposer({ username: "alice" }, proposer),
    ).toBe(true);
    expect(
      userMatchesProposer({ github: "alice-gh" }, proposer),
    ).toBe(true);
    expect(userMatchesProposer({ username: "bob" }, proposer)).toBe(false);
    expect(canEditProposal({ username: "alice" }, proposer, "listed")).toBe(
      true,
    );
    expect(canEditProposal({ username: "alice" }, proposer, "claimed")).toBe(
      false,
    );
  });

  it("userMatchesProposer matches fresh org admin", () => {
    const fresh = new Date().toISOString();
    const stale = new Date(Date.now() - 100 * 86_400_000).toISOString();
    const orgProposer = { github: "plebly", agent: "alice", id: "github:1" };
    expect(
      userMatchesProposer(
        {
          id: "github:2",
          github: "carol",
          github_orgs: [
            { login: "plebly", role: "admin", verified_at: fresh },
          ],
        },
        orgProposer,
        "org",
      ),
    ).toBe(true);
    expect(
      userMatchesProposer(
        {
          id: "github:2",
          github: "carol",
          github_orgs: [
            { login: "plebly", role: "admin", verified_at: stale },
          ],
        },
        orgProposer,
        "org",
      ),
    ).toBe(false);
    expect(
      canEditProposal(
        {
          id: "github:2",
          github: "carol",
          github_orgs: [
            { login: "plebly", role: "admin", verified_at: fresh },
          ],
        },
        orgProposer,
        "listed",
        "org",
      ),
    ).toBe(true);
  });

  it("deliverableChipHtml only accepts https URLs", () => {
    expect(deliverableChipHtml("http://insecure.example")).toBe("");
    expect(deliverableChipHtml("https://example.com/out")).toContain(
      "example.com/out",
    );
  });

  it("milestonesHtml tucks verify/oos behind details", () => {
    const html = milestonesHtml([
      {
        id: "m1",
        deliverable: "Ship checklist",
        verification: "Page loads",
        out_of_scope: "Mainnet",
        allocation_sats: 50_000,
        deadline: "2026-08-15",
      },
    ]);
    expect(html).toContain("milestone-more");
    expect(html).toContain("<summary>Details</summary>");
  });

  it("proposalContextHtml merges deps and related work", () => {
    const html = proposalContextHtml(
      [
        {
          kind: "external",
          label: "Prior",
          ref: "https://example.com/dep",
          note: "See also https://example.com/note",
        },
      ],
      [
        {
          label: "Spec",
          url: "https://example.com/spec",
          note: "Background at https://example.com/bg",
        },
      ],
    );
    expect(html).toContain("proposal-context");
    expect(html).toContain("Depends on");
    expect(html).toContain("Related work");
    expect(html).toContain("Prior");
    expect(html).toContain("Spec");
    expect(html).toContain('href="https://example.com/dep"');
    expect(html).toContain('href="https://example.com/spec"');
    expect(html).toContain('href="https://example.com/note"');
    expect(html).toContain('href="https://example.com/bg"');
  });

  it("funding bar stays slim without duplicate stats", () => {
    const html = proposalFundingBarHtml(50_000, 100_000, 500_000);
    expect(html).toContain("funding-meter");
    expect(html).toContain("50,000 sats to open");
    // Floor target label: applications open at the claim floor.
    expect(html).toContain("50,000 sats raised · Applications open at 100,000 sats");
    expect(html).not.toContain("goal 500,000");
    expect(visibleText(html)).not.toMatch(/floor/i);
    expect(html).toContain("funding-marker-floor");
    expect(html).not.toContain("funding-marker-lock");
    expect(html).not.toContain("proposal-stats");
  });

  it("funding bar always labels the open threshold separately from target", () => {
    const html = proposalFundingBarHtml(5_000, 10_000, 100_000);
    expect(html).toContain("5,000 sats to open");
    expect(html).toContain("5,000 sats raised · Applications open at 10,000 sats");
    expect(html).not.toContain("goal 100,000 sats");
    expect(html).not.toMatch(/\/ 100,000 sats · /);

    // Once open, the goal is the one target.
    const open = proposalFundingBarHtml(50_000, 10_000, 100_000);
    expect(open).toContain("50,000 of 100,000 sats goal (50%)");
    expect(open).not.toContain("to open");
  });

  it("funding bar shows lock markers only for funding_threshold_sats", () => {
    const html = proposalFundingBarHtml(50_000, 10_000, 200_000, [
      {
        deliverable: "Ship A",
        verification: "PR merged with tests",
        out_of_scope: "Docs",
        allocation_sats: 100_000,
        funding_threshold_sats: 100_000,
        deadline: "2026-12-01",
        id: "m1",
      },
    ]);
    expect(html).toContain("funding-marker-threshold");
    expect(html).toContain("funding-marker-lock");
    expect(html).toContain("is-locked");
  });

  it("card track scales to target and does not treat floor as the ceiling", () => {
    const html = fundingBarTrackHtml(5_000, 10_000, "progress", 100_000);
    expect(html).toContain('aria-valuemax="100000"');
    expect(html).toContain('style="width:5%"');
    expect(html).toContain("progress-floor");
    expect(html).not.toContain("progress-toward-target");

    const pastFloor = fundingBarTrackHtml(50_000, 10_000, "progress", 100_000);
    expect(pastFloor).toContain("progress-toward-target");
    expect(pastFloor).toContain('style="width:10%"'); // green to floor
    expect(pastFloor).toContain('style="width:40%"'); // tertiary toward target
  });

  it("labels open-to-claim past floor and overfunded only past target", () => {
    expect(isPastFundingTarget(50_000, 100_000)).toBe(false);
    expect(isPastFundingTarget(100_001, 100_000)).toBe(true);
    expect(isPastFundingTarget(1_000_000, null)).toBe(false);

    const pastFloor = fundingProgressHtml(50_000, 10_000, 100_000);
    expect(pastFloor).toContain("Open to apply");
    expect(pastFloor).not.toContain("Overfunded");

    const pastTarget = fundingProgressHtml(250_000, 10_000, 100_000);
    expect(pastTarget).toContain("Fully funded");
    expect(pastTarget).not.toContain("Overfunded");
    expect(pastTarget).not.toMatch(/\d{3}%/);
    expect(pastTarget).toContain("250,000 sats raised · goal 100,000 sats");
    expect(pastTarget).not.toContain("claim floor");

    const noTarget = fundingProgressHtml(50_000, 10_000, null);
    expect(noTarget).toContain("Open to apply");
    expect(noTarget).not.toContain("Overfunded");
  });

  it("does not show Open to apply when claimed or awarded", () => {
    const claimed = fundingProgressHtml(50_000, 10_000, 100_000, [], {
      status: "claimed",
      claimer: "alice",
      proposal_type: "bounty",
    });
    expect(claimed).toContain("Claimed");
    expect(claimed).not.toContain("Open to apply");
    expect(claimed).not.toContain("claimable");
    expect(claimed).not.toContain("to open");
    // No longer raising: just "X raised", no target (UI UX H2).
    expect(claimed).toContain("50,000 sats raised");
    expect(visibleText(claimed)).not.toMatch(/goal|of 100,000/);
    expect(visibleText(claimed)).not.toMatch(/floor/i);
    expect(claimed).not.toContain("Applications open at");
    expect(claimed).toContain("Opened at 10,000 sats, reached");

    const claimableOpen = fundingProgressHtml(50_000, 10_000, 100_000, [], {
      status: "claimable",
      proposal_type: "bounty",
    });
    expect(claimableOpen).toContain("Open to apply");
    expect(claimableOpen).toContain("Applications open at 10,000 sats");

    const withClaimer = fundingProgressHtml(50_000, 10_000, null, [], {
      status: "claimable",
      claimer: "bob",
    });
    expect(withClaimer).not.toContain("Open to apply");
    expect(withClaimer).toContain("Applications closed");
    expect(withClaimer).not.toContain("to open");
    expect(withClaimer).toContain("50,000 sats raised");
    expect(visibleText(withClaimer)).not.toMatch(/floor/i);
  });

  it("keeps to-open goal copy while still funding toward the floor", () => {
    const funding = fundingProgressHtml(5_000, 10_000, null, [], {
      status: "listed",
      proposal_type: "bounty",
    });
    expect(funding).toContain("5,000 sats to open");
    expect(funding).toContain("5,000 sats raised · Applications open at 10,000 sats");
  });

  it("fundingBarScale always includes floor and ignores allocation-only milestones", () => {
    const empty = fundingBarScale(10_000, null, []);
    expect(empty.scale).toBe(10_000);
    expect(empty.markers).toEqual([
      expect.objectContaining({ kind: "floor", sats: 10_000 }),
    ]);

    const withTarget = fundingBarScale(10_000, 500_000, [
      {
        deliverable: "A",
        verification: "Bbbbbbbbbb",
        out_of_scope: "C",
        allocation_sats: 250_000,
        deadline: "2026-12-01",
      },
    ]);
    expect(withTarget.scale).toBe(500_000);
    expect(withTarget.markers.every((m) => m.kind === "floor")).toBe(true);

    const withThreshold = fundingBarScale(10_000, 200_000, [
      {
        deliverable: "A",
        verification: "Bbbbbbbbbb",
        out_of_scope: "C",
        allocation_sats: 50_000,
        funding_threshold_sats: 150_000,
        deadline: "2026-12-01",
        id: "m1",
      },
    ]);
    expect(withThreshold.scale).toBe(200_000);
    expect(withThreshold.markers.map((m) => m.kind)).toEqual([
      "floor",
      "threshold",
    ]);
  });

  it("shareSlotHtml offers a single Share control", () => {
    const path = "proposals/listed/knots-spam-heuristics.md";
    const html = shareSlotHtml("Knots spam heuristics", path, "PLEBLY-42");
    expect(proposalShareUrl(path, "PLEBLY-42")).toContain("/p/plebly-42");
    expect(html).toContain("proposal-share-slot");
    expect(html).toContain('data-share="native"');
    expect(html).toContain("fa-share-nodes");
    expect(html).not.toContain('data-share="copy"');
    expect(html).not.toContain("fa-x-twitter");
    expect(html).not.toContain("fa-reddit");
    expect(html).not.toContain("intent/post");
  });

  it("structuredFundingPanelHtml is bounty+escrow only", () => {
    expect(
      structuredFundingPanelHtml({
        id: "PLEBLY-1",
        escrow_address: "tb1qtest",
        proposal_type: "bounty",
        milestones: [],
      } as Proposal),
    ).toContain('id="structured-funding"');
    expect(
      structuredFundingPanelHtml({
        id: "PLEBLY-1",
        escrow_address: "tb1qtest",
        proposal_type: "direct",
        milestones: [],
      } as Proposal),
    ).toBe("");
    expect(
      structuredFundingPanelHtml({
        id: "PLEBLY-1",
        proposal_type: "bounty",
        milestones: [],
      } as Proposal),
    ).toBe("");
    expect(
      structuredFundingPanelHtml({
        id: "PLEBLY-1",
        escrow_address: "tb1qbuilder",
        proposal_type: "bounty",
        funding_route: "direct-builder",
        milestones: [],
      } as Proposal),
    ).toBe("");
  });

  it("bindStructuredFunding does not fetch when the catalog says there is no structured record", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    document.body.innerHTML = structuredFundingPanelHtml({
      id: "PLEBLY-KNOTS-SIZE-VALUE-SPAM",
      escrow_address: "tb1qtest",
      proposal_type: "bounty",
      milestones: [],
    } as Proposal);
    bindStructuredFunding(document, "PLEBLY-KNOTS-SIZE-VALUE-SPAM", null);
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector("#structured-funding")?.hidden).toBe(true);
  });

  it("bindStructuredFunding shows Type 1 ready copy, hash-gates, and never offers broadcast", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/structured-funding")) {
          return new Response(
            JSON.stringify({
              psbt_kind: "single",
              structured: { state: "psbt_ready", sha256: "aa".repeat(32) },
            }),
          );
        }
        return new Response(
          JSON.stringify({
            branches: {
              state: "ready",
              items: [
                {
                  allocation_id: "bounty",
                  kind: "clean",
                  sha256: "aa".repeat(32),
                  locktime: 0,
                  psbt_base64: "cHNidP8BAAD4",
                },
              ],
            },
            selected: { bounty: { kind: "clean", sha256: "aa".repeat(32) } },
            signoff: { bounty: { signed: 0, required_threshold: 2, state: "open" } },
          }),
        );
      }),
    );
    document.body.innerHTML = structuredFundingPanelHtml({
      id: "PLEBLY-1",
      escrow_address: "tb1qtest",
      proposal_type: "bounty",
      milestones: [],
    } as Proposal);
    bindStructuredFunding(document, "PLEBLY-1");
    await vi.waitFor(() => {
      expect(document.querySelector("#structured-funding")?.hidden).toBe(false);
    });
    const panel = document.querySelector("#structured-funding");
    expect(panel).toBeInstanceOf(HTMLDetailsElement);
    expect((panel as HTMLDetailsElement).open).toBe(false);
    expect(document.querySelector("#structured-funding-status")?.textContent).toMatch(
      /Type 1/,
    );
    expect(document.querySelector("#structured-funding-status")?.textContent).toMatch(
      /Structure/,
    );
    expect(document.querySelector("#branch-psbt-verify")).toBeTruthy();
    expect(document.body.innerHTML).toContain("Release PSBT (base64) — not a settle txid");
    expect(document.body.innerHTML).toContain("STRUCTURE OUTPUTS");
    expect(document.body.innerHTML).toContain("not</strong> Donate/escrow");
    expect(document.body.innerHTML).toContain("Needs 0/2 signatures (cosign");
    const ready = document.querySelector<HTMLButtonElement>("#branch-sign-ready");
    expect(ready?.disabled).toBe(true);
    expect(ready?.title || "").toMatch(/Release PSBT/);
    expect(panel?.textContent || "").not.toContain("a".repeat(32));
    expect(panel?.querySelector(".copy-btn-icon .fa-copy")).toBeTruthy();
    expect(panel?.querySelector(".copy-btn-icon")?.getAttribute("data-copy")).toBe(
      "aa".repeat(32),
    );
    // Public panel never offers a Broadcast CTA (broadcast stays in Sparrow).
    expect(document.body.innerHTML).not.toMatch(/>\s*Broadcast\s*</);
    expect(document.body.innerHTML).not.toContain("cHNidP8");
    vi.unstubAllGlobals();
  });

  it("bindStructuredFunding shows voided state without signing affordances", async () => {
    let branchesFetched = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/structured-funding")) {
          return new Response(
            JSON.stringify({
              psbt_kind: "single",
              structured: {
                state: "voided",
                void_reason: "clone_cleared",
                voided_at: "2026-10-07T12:00:00.000Z",
              },
            }),
          );
        }
        if (String(url).includes("/branches")) {
          branchesFetched = true;
        }
        return new Response(JSON.stringify({}));
      }),
    );
    document.body.innerHTML = structuredFundingPanelHtml({
      id: "PLEBLY-2026-001",
      escrow_address: "tb1qtest",
      proposal_type: "bounty",
      milestones: [],
    } as Proposal);
    bindStructuredFunding(document, "PLEBLY-2026-001");
    await vi.waitFor(() => {
      expect(document.querySelector("#structured-funding")?.hidden).toBe(false);
    });
    const status = document.querySelector("#structured-funding-status")?.textContent || "";
    expect(status).toContain("Structure voided");
    expect(status).toContain("Cleared: duplicate of another proposal's funding");
    expect(document.querySelector("#branch-psbt-verify")).toBeFalsy();
    expect(document.querySelector("#branch-sign-ready")).toBeFalsy();
    expect(document.body.innerHTML).not.toContain("STRUCTURE OUTPUTS");
    expect(document.body.innerHTML).not.toContain("Release PSBT");
    expect(branchesFetched).toBe(false);
    vi.unstubAllGlobals();
  });

  it("bindStructuredFunding shows unknown state as non-signable", async () => {
    let branchesFetched = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/structured-funding")) {
          return new Response(
            JSON.stringify({
              psbt_kind: "single",
              structured: { state: "some_future_state" },
            }),
          );
        }
        if (String(url).includes("/branches")) {
          branchesFetched = true;
        }
        return new Response(JSON.stringify({}));
      }),
    );
    document.body.innerHTML = structuredFundingPanelHtml({
      id: "PLEBLY-2026-002",
      escrow_address: "tb1qtest",
      proposal_type: "bounty",
      milestones: [],
    } as Proposal);
    bindStructuredFunding(document, "PLEBLY-2026-002");
    await vi.waitFor(() => {
      expect(document.querySelector("#structured-funding")?.hidden).toBe(false);
    });
    const status = document.querySelector("#structured-funding-status")?.textContent || "";
    expect(status).toMatch(/Structure unavailable/i);
    expect(status).toMatch(/cannot be signed/);
    expect(status).not.toMatch(/ready for keyholders/i);
    expect(document.querySelector("#branch-psbt-verify")).toBeFalsy();
    expect(branchesFetched).toBe(false);
    vi.unstubAllGlobals();
  });

  it("bindStructuredFunding shows broadcast state with body and branches", async () => {
    let branchesFetched = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/structured-funding")) {
          return new Response(
            JSON.stringify({
              psbt_kind: "single",
              structured: {
                state: "broadcast",
                sha256: "bb".repeat(32),
                settle_txid: "cc".repeat(32),
              },
            }),
          );
        }
        if (String(url).includes("/branches")) {
          branchesFetched = true;
          return new Response(
            JSON.stringify({
              branches: { state: "ready", items: [] },
              selected: {},
              signoff: {},
            }),
          );
        }
        return new Response(JSON.stringify({}));
      }),
    );
    document.body.innerHTML = structuredFundingPanelHtml({
      id: "PLEBLY-2026-003",
      escrow_address: "tb1qtest",
      proposal_type: "bounty",
      milestones: [],
    } as Proposal);
    bindStructuredFunding(document, "PLEBLY-2026-003");
    await vi.waitFor(() => {
      expect(document.querySelector("#structured-funding")?.hidden).toBe(false);
    });
    const status = document.querySelector("#structured-funding-status")?.textContent || "";
    expect(status).toMatch(/broadcast/i);
    expect(status).toMatch(/awaiting confirmation/i);
    expect(status).not.toMatch(/unknown state/i);
    expect(status).not.toMatch(/ready for keyholders/i);
    expect(document.body.innerHTML).toContain("STRUCTURE OUTPUTS");
    expect(branchesFetched).toBe(true);
    vi.unstubAllGlobals();
  });

  it("STRUCTURED_FUNDING_KNOWN_STATES includes all Workers API states", () => {
    expect(STRUCTURED_FUNDING_KNOWN_STATES).toContain("awaiting_funds");
    expect(STRUCTURED_FUNDING_KNOWN_STATES).toContain("psbt_ready");
    expect(STRUCTURED_FUNDING_KNOWN_STATES).toContain("broadcast");
    expect(STRUCTURED_FUNDING_KNOWN_STATES).toContain("confirmed");
    expect(STRUCTURED_FUNDING_KNOWN_STATES).toContain("voided");
    expect(STRUCTURED_FUNDING_KNOWN_STATES).toHaveLength(5);
  });

  it("structure outs hard-label roles and never invite bond/donate sends", () => {
    expect(structureOutRoleLabel("")).toBe("structure out");
    expect(structureOutRoleLabel("bounty")).toBe("bounty / allocation");
    expect(structureOutRoleLabel("reviewer_reserve")).toBe("reviewer reserve");
    expect(structureOutRoleLabel("kh_fee")).toBe("keyholder fee");
    expect(
      structuredFundingStageSentence("awaiting_funds", "Type 1 (single bounty)"),
    ).toMatch(/Structure · waiting/);
    expect(
      structuredFundingStageSentence("psbt_ready", "Type 1 (single bounty)"),
    ).toMatch(/does not broadcast/);
  });

  it("voided state shows neutral label with reason, unknown states are non-signable", () => {
    expect(
      structuredFundingStageSentence("voided", "Type 1 (single bounty)", "clone_cleared"),
    ).toContain("Structure voided");
    expect(
      structuredFundingStageSentence("voided", "Type 1 (single bounty)", "clone_cleared"),
    ).toContain("Cleared: duplicate of another proposal's funding");

    expect(
      structuredFundingStageSentence("voided", "Type 1 (single bounty)", "inputs_spent"),
    ).toContain("Inputs already spent on-chain");

    expect(
      structuredFundingStageSentence("voided", "Type 1 (single bounty)"),
    ).toBe("Type 1 (single bounty) — Structure voided.");

    expect(
      structuredFundingStageSentence("voided", "Type 1 (single bounty)", "some_other_reason"),
    ).toContain("some_other_reason");
    // Voided sentence includes reason without "Voided:" prefix (already says "Structure voided")
    expect(
      structuredFundingStageSentence("voided", "Type 1 (single bounty)", "some_other_reason"),
    ).toContain("Structure voided");

    // Unknown states show "Structure unavailable"
    expect(
      structuredFundingStageSentence("unknown_state", "Type 1 (single bounty)"),
    ).toMatch(/Structure unavailable/i);
    expect(
      structuredFundingStageSentence("unknown_state", "Type 1 (single bounty)"),
    ).toMatch(/cannot be signed/);
    expect(
      structuredFundingStageSentence("unknown_state", "Type 1 (single bounty)"),
    ).not.toMatch(/ready for keyholders/i);
  });

  it("broadcast state shows awaiting confirmation, not ready for keyholders", () => {
    const sentence = structuredFundingStageSentence("broadcast", "Type 1 (single bounty)");
    expect(sentence).toMatch(/broadcast/i);
    expect(sentence).toMatch(/awaiting confirmation/i);
    expect(sentence).not.toMatch(/ready for keyholders/i);
    expect(sentence).not.toMatch(/unknown state/i);
  });

  it("voidReasonLabel returns correct messages for known reasons", () => {
    expect(voidReasonLabel("clone_cleared")).toBe(
      "Cleared: duplicate of another proposal's funding",
    );
    expect(voidReasonLabel("inputs_spent")).toBe("Inputs already spent on-chain");
    // Custom reasons returned without "Voided:" prefix (callers add context)
    expect(voidReasonLabel("custom_reason")).toBe("custom_reason");
    expect(voidReasonLabel(undefined)).toBe("");
    expect(voidReasonLabel("")).toBe("");
  });

  it("void_reason with HTML renders as literal text in bindStructuredFunding", async () => {
    const xss = '<img src=x onerror=alert(1)>';
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/structured-funding")) {
          return new Response(
            JSON.stringify({
              psbt_kind: "single",
              structured: {
                state: "voided",
                void_reason: xss,
                voided_at: "2026-10-07T12:00:00.000Z",
              },
            }),
          );
        }
        if (String(url).includes("/branches")) {
          return new Response("[]", { status: 404 });
        }
        return new Response("Not found", { status: 404 });
      }),
    );
    document.body.innerHTML = structuredFundingPanelHtml({
      id: "PLEBLY-XSS-TEST",
      path: "proposals/listed/xss-test.md",
      title: "XSS Test",
      status: "listed",
      escrow_address: "tb1qxss",
      target_sats: null,
      submission_fee_txid: null,
      created_at: null,
      escrow_index: null,
      body: "",
      proposal_type: "bounty",
      milestones: [],
    } as Proposal);
    bindStructuredFunding(document, "PLEBLY-XSS-TEST");
    await vi.waitFor(() => {
      expect(document.querySelector("#structured-funding")?.hidden).toBe(false);
    });
    const status = document.querySelector("#structured-funding-status")?.textContent || "";
    expect(status).toContain("Structure voided");
    // The malicious HTML must appear as literal text, not as an element
    expect(status).toContain(xss);
    expect(document.querySelector("#structured-funding-status img")).toBeNull();
    const innerHTML = document.querySelector("#structured-funding-status")?.innerHTML || "";
    expect(innerHTML).not.toContain("<img");
    expect(innerHTML).toContain("&lt;img");
    vi.unstubAllGlobals();
  });

  it("branchSignoffStageLabel shows progress and settled states", () => {
    expect(branchSignoffStageLabel({ signed: 1, required_threshold: 3, state: "open" })).toMatch(
      /Needs 1\/3 signatures \(cosign/,
    );
    expect(
      branchSignoffStageLabel({
        signed: 3,
        required_threshold: 3,
        state: "threshold_met",
      }),
    ).toMatch(/ready to broadcast in Sparrow/);
    expect(
      branchSignoffStageLabel({
        signed: 3,
        required_threshold: 3,
        state: "settled",
        settle_txid: "ab".repeat(32),
      }),
    ).toMatch(/Settled/);
  });

  it("structuredFundingBodyHtml shows STRUCTURE OUTPUTS without bond/donate copy", () => {
    const body = structuredFundingBodyHtml({
      pool_refund_address: "tb1qrefund",
      structured: {
        state: "psbt_ready",
        sha256: "cd".repeat(32),
        decode: {
          locktime: 0,
          version: 2,
          miner_fee_sats: 200,
          inputs: [{ address: "tb1qin", amount_sats: 100_000 }],
          outputs: [
            { address: "tb1qbounty", amount_sats: 80_000, label: "bounty" },
            { address: "tb1qreserve", amount_sats: 10_000, label: "" },
          ],
        },
      },
    });
    expect(body).toContain("STRUCTURE OUTPUTS");
    expect(body).toContain("not</strong> Donate/escrow");
    expect(body).toContain("not</strong> claim bond");
    expect(body).toContain("bounty / allocation");
    expect(body).toContain("structure out");
    expect(body).toContain("escrow in");
    expect(body).not.toContain("CLAIM BOND");
    expect(body).not.toContain("DONATE / ESCROW ADDRESS");
  });

  it("donateModalHtml returns empty when structured_state is voided", () => {
    const html = donateModalHtml({
      id: "PLEBLY-1",
      path: "proposals/listed/PLEBLY-1.md",
      title: "Test",
      status: "listed",
      escrow_address: "tb1qtest",
      structured_state: "voided",
      milestones: [],
    } as Proposal);
    expect(html).toBe("");
  });

  it("donateModalHtml returns empty when accepting_funds is false", () => {
    const html = donateModalHtml({
      id: "PLEBLY-1",
      path: "proposals/listed/PLEBLY-1.md",
      title: "Test",
      status: "listed",
      escrow_address: "tb1qtest",
      accepting_funds: false,
      milestones: [],
    } as Proposal);
    expect(html).toBe("");
  });

  it("donateModalHtml returns empty when structured_state is unknown", () => {
    const html = donateModalHtml({
      id: "PLEBLY-1",
      path: "proposals/listed/PLEBLY-1.md",
      title: "Test",
      status: "listed",
      escrow_address: "tb1qtest",
      structured_state: "some_unknown_state",
      milestones: [],
    } as Proposal);
    expect(html).toBe("");
  });

  it("donateModalHtml returns content when structured_state is awaiting_funds", () => {
    const html = donateModalHtml({
      id: "PLEBLY-1",
      path: "proposals/listed/PLEBLY-1.md",
      title: "Test",
      status: "listed",
      escrow_address: "tb1qtest",
      structured_state: "awaiting_funds",
      milestones: [],
    } as Proposal);
    expect(html).toContain("donate-modal");
    expect(html).toContain("tb1qtest");
  });

  it("donateModalHtml returns content when no blocking fields set", () => {
    const html = donateModalHtml({
      id: "PLEBLY-1",
      path: "proposals/listed/PLEBLY-1.md",
      title: "Test",
      status: "listed",
      escrow_address: "tb1qtest",
      milestones: [],
    } as Proposal);
    expect(html).toContain("donate-modal");
    expect(html).toContain("tb1qtest");
  });
});

describe("donate balance line", () => {
  it("names escrow when the listing holds the coins", () => {
    expect(donateBalanceStatus(20_000, 10_000, false)).toContain("escrow");
    expect(donateBalanceStatus(10_000, 10_000, false)).toContain("Escrow balance");
  });

  it("names the builder when donors pay the builder", () => {
    const added = donateBalanceStatus(20_000, 10_000, true);
    expect(added).toContain("with the builder");
    expect(added).not.toMatch(/escrow/i);
    const same = donateBalanceStatus(10_000, 12_000, true);
    expect(same).toBe("The builder's balance is now 10,000 sats.");
    expect(same).not.toMatch(/escrow|refund/i);
  });
});

describe("donatePanelHtml Lightning-only direct-builder", () => {
  it("renders the Lightning donate panel when lightning_address is set without pay_to_address", () => {
    const html = donatePanelHtml(
      {
        id: "PLEBLY-LN-1",
        path: "proposals/listed/PLEBLY-LN-1.md",
        title: "Lightning Campaign",
        status: "listed",
        proposal_type: "direct",
        funding_route: "direct-builder",
        pay_to_address: null,
        lightning_address: "alice@getalby.com",
        escrow_address: null,
        milestones: [],
      } as unknown as Proposal,
      { signedIn: true },
    );
    expect(html).toContain('id="donate"');
    expect(html).toContain('id="donate-rail-lightning"');
    expect(html).not.toContain("A pay-to address opens when a builder is awarded.");
  });
});
