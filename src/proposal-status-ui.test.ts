import { describe, expect, it } from "vitest";
import {
  projectOutcomeHtml,
  proposalCurrentStep,
  proposalStepperHtml,
  statusClass,
  statusLabel,
  statusPillHtml,
} from "./proposal-status-ui";
import type { Proposal } from "./types";

const p = (status: string, proposal_type?: string, release_blocked_reason?: string) =>
  ({
    status,
    proposal_type,
    release_blocked_reason,
    funding_route: "multisig",
  }) as unknown as Proposal;

/** Labels in stepper order, with the current step marked by "*". */
function stepper(prop: Proposal): string[] {
  return [...proposalStepperHtml(prop).matchAll(/proposal-step-(\w+)"[^>]*>(\w+)</g)].map(
    ([, state, label]) => (state === "current" ? `*${label}` : label),
  );
}

describe("proposalCurrentStep", () => {
  it("bounty claimable is Award; direct claimable is Fund", () => {
    expect(proposalCurrentStep(p("claimable"))).toBe("Award");
    expect(proposalCurrentStep(p("claimable", "bounty"))).toBe("Award");
    expect(proposalCurrentStep(p("claimable", "direct"))).toBe("Fund");
  });

  it("listed and funding are Fund for both types", () => {
    for (const t of ["bounty", "direct"]) {
      expect(proposalCurrentStep(p("listed", t))).toBe("Fund");
      expect(proposalCurrentStep(p("funding", t))).toBe("Fund");
    }
  });

  it("pr_open, unindexed and unknown statuses are List", () => {
    for (const s of ["pr_open", "unindexed", "xyz", ""]) {
      expect(proposalCurrentStep(p(s))).toBe("List");
    }
  });

  it("a listing that pays the builder does not say it is still raising", () => {
    expect(statusLabel("listed", true)).toBe("Listed");
    expect(statusPillHtml("listed", true)).toContain("Listed");
    expect(statusPillHtml("listed", true)).not.toContain("still raising");
    expect(statusPillHtml("refunding", true)).toContain("Paid");
    expect(statusPillHtml("refunding", true)).toContain("status-good");
    expect(projectOutcomeHtml("underfunded", null, true)).toContain(
      "The gift window ended.",
    );
    expect(statusLabel("listed")).toBe("Listed — still raising");
  });

  it("release_blocked_reason wins over status", () => {
    expect(proposalCurrentStep(p("listed", "bounty", "hold"))).toBe("Release");
  });
});

describe("proposalStepperHtml", () => {
  it("bounty path has Award; direct path does not", () => {
    expect(stepper(p("listed"))).toEqual(["List", "*Fund", "Award", "Build", "Review", "Release"]);
    expect(stepper(p("listed", "direct"))).toEqual(["List", "*Fund", "Build", "Review", "Release"]);
  });

  it("rejected inserts Rebuttal after Review and marks it current", () => {
    expect(stepper(p("rejected"))).toEqual([
      "List", "Fund", "Award", "Build", "Review", "*Rebuttal", "Release",
    ]);
    expect(stepper(p("rejected", "direct"))).toEqual([
      "List", "Fund", "Build", "Review", "*Rebuttal", "Release",
    ]);
  });

  it("non-rejected paths never show Rebuttal", () => {
    expect(stepper(p("in_review"))).not.toContain("Rebuttal");
    expect(stepper(p("completed", "direct"))).not.toContain("Rebuttal");
  });

  it("a listing that pays the builder ends on Pay", () => {
    const listed = {
      status: "listed",
      proposal_type: "bounty",
      funding_route: "direct-builder",
    } as unknown as Proposal;
    const done = {
      status: "completed",
      proposal_type: "bounty",
      funding_route: "direct-builder",
    } as unknown as Proposal;
    expect(stepper(listed)).toEqual(["List", "*Fund", "Award", "Build", "Review", "Pay"]);
    expect(proposalCurrentStep(done)).toBe("Pay");
    expect(stepper(done)).toContain("*Pay");
    expect(stepper(done)).not.toContain("Release");
  });
});

describe("statusClass", () => {
  it("known-but-unbucketed and unknown statuses are both neutral", () => {
    expect(statusClass("pr_open")).toBe("status-neutral");
    expect(statusClass("unindexed")).toBe("status-neutral");
    expect(statusClass("not_a_status")).toBe("status-neutral");
  });
});
