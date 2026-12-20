import { describe, expect, it } from "vitest";
import {
  LIGHTNING_ONLY_SINCE,
  sinceLightningOnly,
  type PublicDonation,
} from "./donations-page";

function row(id: string, donated_at: string): PublicDonation {
  return {
    id,
    amount_sats: 1000,
    target_type: "project",
    target_id: "PLEBLY-2026-012",
    target_label: "Demo",
    donated_at,
    anonymous: true,
    donor_display: null,
  };
}

describe("gifts before Lightning only", () => {
  it("keeps gifts from the cutoff on and drops older or undated ones", () => {
    const rows = [
      row("new", "2026-12-10T00:00:00Z"),
      row("edge", LIGHTNING_ONLY_SINCE),
      row("old", "2026-09-28T13:45:33.356Z"),
      row("bad", "not a date"),
    ];
    expect(sinceLightningOnly(rows).map((d) => d.id)).toEqual(["new", "edge"]);
  });

  it("is the workers#140 merge time", () => {
    expect(LIGHTNING_ONLY_SINCE).toBe("2026-12-03T17:05:52Z");
  });
});
