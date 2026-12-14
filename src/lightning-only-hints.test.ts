import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
});

const LN_HINT = "Your Lightning Address (you@wallet.com). Required to apply to build.";

async function load(network: string, rails: { onchain: boolean; lightning: boolean }) {
  vi.resetModules();
  vi.stubEnv("VITE_BITCOIN_NETWORK", network);
  const config = await import("./config");
  config.applyPaymentRails({
    onchain_payments_enabled: rails.onchain,
    lightning_payments_enabled: rails.lightning,
  });
  const payout = await import("./payout-destination");
  return { config, payout };
}

describe("account payout hint while on-chain gifts are off", () => {
  for (const escrowOn of [true, false]) {
    it("shows the Lightning hint when Lightning is on (escrowOn=" + escrowOn + ")", async () => {
      const { payout } = await load("signet", { onchain: false, lightning: true });
      expect(payout.accountPayoutHint(escrowOn)).toBe(LN_HINT);
    });

    it("says payouts are paused when Lightning is off too (escrowOn=" + escrowOn + ")", async () => {
      const { payout } = await load("signet", { onchain: false, lightning: false });
      expect(payout.accountPayoutHint(escrowOn)).toBe("Payouts are paused right now.");
    });
  }

  it("keeps the legacy on-chain hint while on-chain gifts are on", async () => {
    const { payout } = await load("signet", { onchain: true, lightning: false });
    expect(payout.accountPayoutHint()).toMatch(/Refund \+ claim payout/);
    expect(payout.accountPayoutHint(false)).toMatch(/on-chain/);
  });
});

describe("propose signing-address error prefix", () => {
  it("uses tb1 on signet and bc1 on mainnet", async () => {
    vi.stubEnv("VITE_BITCOIN_NETWORK", "signet");
    let config = await import("./config");
    expect(config.addressHrp()).toBe("tb1");
    vi.resetModules();
    vi.stubEnv("VITE_BITCOIN_NETWORK", "mainnet");
    config = await import("./config");
    expect(config.addressHrp()).toBe("bc1");
  });

  it("builds the message from addressHrp, not a hardcoded bc1", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/propose-page.ts", "utf8");
    expect(src).toContain(
      "Enter a \${addressHrp()}… address you control. It only signs this listing. Gifts go to your Lightning Address.",
    );
    expect(src).not.toContain("Enter a bc1… address you control.");
  });
});
