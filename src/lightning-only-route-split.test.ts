import { describe, expect, it } from "vitest";
import type { Proposal } from "./types";

const base = (over: Partial<Proposal>): Proposal =>
  ({
    id: "PLEBLY-2026-099",
    path: "proposals/listed/PLEBLY-2026-099.md",
    title: "T",
    status: "completed",
    proposal_type: "bounty",
    target_sats: 1_500_000,
    escrow_address: null,
    escrow_shared: false,
    milestones: [],
    balance_sats: 0,
    body: "",
    ...over,
  }) as Proposal;

const escrow = (over: Partial<Proposal> = {}) => base({ funding_route: "multisig", ...over });
const direct = (over: Partial<Proposal> = {}) => base({ funding_route: "direct-builder", ...over });

describe("Lightning-only copy split by listing route", () => {
  it("home card meter: a completed direct-pay listing draws the direct gift meter, with no on-chain text", async () => {
    const { progressHtml } = await import("./home-page");
    const html = progressHtml(direct(), 10_000);
    expect(html).toContain("Paid to the builder");
    expect(html).not.toContain("Paid out on-chain");
    expect(html).not.toContain("on-chain");
  });

  it("home card meter: a completed escrow listing keeps 'Paid out on-chain'", async () => {
    const { progressHtml } = await import("./home-page");
    const html = progressHtml(escrow(), 10_000);
    expect(html).toContain("Paid out on-chain");
    
  });

  it("detail meter: a completed escrow listing keeps 'Paid out on-chain'", async () => {
    const { fundingProgressHtml } = await import("./proposal-funding-bar");
    const html = fundingProgressHtml(0, 10_000, 10_000, [], { status: "completed" });
    expect(html).toContain("Paid out on-chain");
  });

  it("detail meter: a completed direct-pay listing uses the direct gift meter, with no on-chain text", async () => {
    const { directGiftMeterHtml } = await import("./proposal-funding-bar");
    const html = directGiftMeterHtml(0, 10_000, "detail");
    expect(html).not.toContain("on-chain");
  });

  it("home card excerpt: direct-pay says donors pay the builder's Lightning Address", async () => {
    const { proposalCardHtml } = await import("./home-page");
    const html = proposalCardHtml(direct({ status: "listed" }), 10_000, false, false);
    expect(html).toContain("Open project. Donors pay the builder's Lightning Address.");
    expect(html).not.toContain("escrow address");
  });

  it("home card excerpt: escrow keeps 'Donors pay its escrow address.'", async () => {
    const { proposalCardHtml } = await import("./home-page");
    const html = proposalCardHtml(
      escrow({ status: "listed", escrow_address: "tb1qescrow000000000000000000000000000000" }),
      10_000,
      false,
      false,
    );
    expect(html).toContain("Open project. Donors pay its escrow address.");
    expect(html).not.toContain("Lightning Address");
  });

  it("proposal description: direct-pay says donors pay the builder's Lightning Address", async () => {
    const { proposalFundingDescription } = await import("./proposal-page");
    expect(proposalFundingDescription(direct())).toBe(
      "Open Bitcoin project. Donors pay the builder's Lightning Address.",
    );
  });

  it("proposal description: escrow keeps 'Donors pay its escrow address.'", async () => {
    const { proposalFundingDescription } = await import("./proposal-page");
    expect(proposalFundingDescription(escrow())).toBe(
      "Open Bitcoin project. Donors pay its escrow address.",
    );
  });

  it("endowment 'How it works' no longer asks anyone to send bitcoin", async () => {
    const { ENDOWMENT_HOW_STEPS } = await import("./endowment-copy");
    expect(ENDOWMENT_HOW_STEPS[0]!.body).toBe("Not open yet. No gifts are accepted.");
  });
});
