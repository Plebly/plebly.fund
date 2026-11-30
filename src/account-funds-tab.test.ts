import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./config")>();
  return { ...actual, WORKERS_API: "https://api.test" };
});

function stubAccount(route: "direct-builder" | "multisig", funds?: { bonds?: unknown[]; refunds?: unknown[] }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/parameters")) {
        return Response.json({ funding_route: route });
      }
      if (url.endsWith("/claims/bonds/mine")) {
        return Response.json({ bonds: funds?.bonds || [] });
      }
      if (url.endsWith("/refunds/mine")) {
        return Response.json({ refunds: funds?.refunds || [] });
      }
      if (url.endsWith("/claims/mine")) return Response.json({ pending: [], ledger: null });
      if (/\/watch(\?|$)/.test(url)) return Response.json({ watches: [] });
      if (url.endsWith("/keyholders/me")) return Response.json({ keyholder: null });
      return new Response("{}", { status: 404 });
    }),
  );
}

async function render(tab?: "funds" | "profile"): Promise<void> {
  document.body.innerHTML = `<div id="app"></div>`;
  sessionStorage.setItem("plebly_session", "test");
  const { clearFundingRouteCache } = await import("./funding-route");
  clearFundingRouteCache();
  const { renderAccount } = await import("./profile-pages");
  await renderAccount(
    {
      user: { id: "github:alice", username: "alice" } as never,
      routeName: "account",
      shell: (inner) => inner,
      rerender: () => undefined,
    },
    tab,
  );
}

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("Account Funds tab", () => {
  it("stays off the direct account until this person has a bond or a refund", async () => {
    stubAccount("direct-builder");
    await render();
    expect(document.body.textContent).not.toContain("Claim bonds");
    expect(document.querySelector('[data-tab="funds"]')).toBeNull();
  });

  it("shows Funds when an escrow bond is already on the account", async () => {
    stubAccount("direct-builder", {
      bonds: [{ proposal_id: "old", status: "refundable", amount_sats: 10000, txid: "ab".repeat(32) }],
    });
    await render();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-tab="funds"]')).toBeTruthy();
    });
    expect(document.querySelector("#funds-bonds-block")).toBeTruthy();
  });

  it("keeps Funds on the account while new listings use escrow", async () => {
    stubAccount("multisig");
    await render();
    expect(document.querySelector('[data-tab="funds"]')).toBeTruthy();
    expect(document.body.textContent).toContain("Claim bonds");
  });
});
