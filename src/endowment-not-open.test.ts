import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./github", async (orig) => ({
  ...(await orig<typeof import("./github")>()),
  listListedProposals: vi.fn(async () => []),
}));
vi.mock("./auth", async (orig) => ({
  ...(await orig<typeof import("./auth")>()),
  fetchCurrentUser: vi.fn(async () => null),
}));

import { ENDOWMENT_OPEN } from "./endowment-copy";
import { heroHtml, renderEndowment } from "./endowment-page";

const ADDR = "tb1qhj27cegpek02g8g4peps0x7gqs0svvs888svyz";

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      String(url).endsWith("/endowment")
        ? Response.json({
            address: ADDR,
            configured: true,
            give_address_usable: true,
            balance_shared_with_escrow: false,
            balance_sats: 10_586,
            balance_unavailable: false,
            total_given_sats: 148_106,
            goal_sats: 1_000_000_000,
            funded_proposal_ids: [],
            contributions: [],
            lightning_available: false,
          })
        : new Response("not mocked", { status: 599 }),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("/endowment while it is not open yet", () => {
  it("is closed", () => {
    expect(ENDOWMENT_OPEN).toBe(false);
  });

  it("shows no balances and no Donate button, even with its own address", async () => {
    await renderEndowment((inner) => inner);
    const app = document.querySelector("#app")!;
    expect(app.textContent).toContain("It is not open yet.");
    expect(app.querySelector(".endowment-donate-btn")).toBeNull();
    expect(app.querySelector("#donate-modal")).toBeNull();
    expect(app.textContent).not.toContain("10,586");
    expect(app.textContent).not.toContain("148,106");
    expect(app.textContent?.toLowerCase()).not.toContain("total given to date");
  });

  it("heroHtml hides the figures and Donate", () => {
    const html = heroHtml({
      configured: true,
      balance: {
        kind: "own",
        address: ADDR,
        balance_sats: 10_586,
        total_given_sats: 148_106,
        goal_sats: 1_000_000_000,
      },
    });
    expect(html).not.toContain("data-open-donate");
    expect(html).not.toContain("10,586");
  });
});
