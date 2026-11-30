import { describe, expect, it } from "vitest";
import { clearFundingRouteCache } from "./funding-route";
import { listingPaysBuilder } from "./listing-route";

describe("listingPaysBuilder", () => {
  it("follows the stamp, then an escrow address, then the platform route", () => {
    clearFundingRouteCache();
    expect(
      listingPaysBuilder({
        funding_route: "direct-builder",
        escrow_address: "tb1qescrow",
      }),
    ).toBe(true);
    expect(
      listingPaysBuilder({
        funding_route: "multisig",
        escrow_address: null,
      }),
    ).toBe(false);
    expect(
      listingPaysBuilder({
        funding_route: null,
        escrow_address: "tb1qescrow",
      }),
    ).toBe(false);
    expect(
      listingPaysBuilder({
        funding_route: null,
        escrow_address: null,
      }),
    ).toBe(true);
  });
});
