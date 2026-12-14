import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertParametersNetwork,
  expectedParametersNetwork,
  mempoolWeb,
  networkLabel,
} from "./config";

describe("lightningUiAllowed", () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("is off on signet even with lightning flags", async () => {
    vi.stubEnv("VITE_BITCOIN_NETWORK", "signet");
    vi.stubEnv("VITE_LIGHTNING", "1");
    const { lightningUiAllowed } = await import("./config");
    expect(lightningUiAllowed()).toBe(false);
  });

  it("is on for mainnet", async () => {
    vi.stubEnv("VITE_BITCOIN_NETWORK", "mainnet");
    const { lightningUiAllowed } = await import("./config");
    expect(lightningUiAllowed()).toBe(true);
  });

  it("is off on mainnet when VITE_LIGHTNING=0", async () => {
    vi.stubEnv("VITE_BITCOIN_NETWORK", "mainnet");
    vi.stubEnv("VITE_LIGHTNING", "0");
    const { lightningUiAllowed } = await import("./config");
    expect(lightningUiAllowed()).toBe(false);
  });

  it("allows explicit flag on testnet staging builds", async () => {
    vi.stubEnv("VITE_BITCOIN_NETWORK", "testnet");
    vi.stubEnv("VITE_LIGHTNING_TESTNET", "1");
    const { lightningUiAllowed } = await import("./config");
    expect(lightningUiAllowed()).toBe(true);
  });
});

describe("assertParametersNetwork", () => {
  it("maps env to parameters overlay expectation", () => {
    expect(expectedParametersNetwork("mainnet")).toBe("mainnet");
    // testnet staging shares the signet parameter overlay (tb1 / floors).
    expect(expectedParametersNetwork("testnet")).toBe("signet");
    expect(expectedParametersNetwork("signet")).toBe("signet");
  });

  it("passes when generated matches expected", () => {
    expect(() =>
      assertParametersNetwork("signet", "signet", 10_000),
    ).not.toThrow();
  });

  it("throws on mismatch", () => {
    expect(() =>
      assertParametersNetwork("mainnet", "signet", 10_000),
    ).toThrow(/parameters network mismatch/);
  });

  it("labels and mempool web cover testnet", () => {
    expect(networkLabel("testnet")).toBe("testnet");
    expect(networkLabel("signet")).toBe("signet");
    expect(networkLabel("mainnet")).toBe("mainnet");
    expect(mempoolWeb("testnet")).toBe("https://mempool.space/testnet");
    expect(mempoolWeb("signet")).toBe("https://mempool.space/signet");
    expect(mempoolWeb("mainnet")).toBe("https://mempool.space");
  });
});

describe("isDonateChromeStatus", () => {
  it("includes fundable and pooling statuses", async () => {
    const { isDonateChromeStatus, isFundableStatus } = await import("./config");
    expect(isFundableStatus("listed")).toBe(true);
    expect(isFundableStatus("in_review")).toBe(false);
    expect(isDonateChromeStatus("listed")).toBe(true);
    expect(isDonateChromeStatus("claimed")).toBe(true);
    expect(isDonateChromeStatus("in_review")).toBe(true);
    expect(isDonateChromeStatus("completed")).toBe(false);
  });
});

describe("payment rail defaults", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("unset VITE_ONCHAIN_PAYMENTS keeps on-chain off and the Lightning Address required", async () => {
    vi.stubEnv("VITE_ONCHAIN_PAYMENTS", undefined);
    vi.stubEnv("VITE_LIGHTNING_PAYMENTS", "1");
    vi.stubEnv("VITE_SIGNET_ONLY", undefined);
    const cfg = await import("./config");
    expect(cfg.onchainPaymentsEnabled()).toBe(false);
    expect(cfg.lightningPaymentsEnabled()).toBe(true);
    expect(cfg.lightningAddressRequired()).toBe(true);
  });

  it("VITE_ONCHAIN_PAYMENTS=1 turns on-chain on and stops requiring the Lightning Address", async () => {
    vi.stubEnv("VITE_ONCHAIN_PAYMENTS", "1");
    vi.stubEnv("VITE_LIGHTNING_PAYMENTS", "1");
    vi.stubEnv("VITE_SIGNET_ONLY", undefined);
    const cfg = await import("./config");
    expect(cfg.onchainPaymentsEnabled()).toBe(true);
    expect(cfg.lightningAddressRequired()).toBe(false);
  });

  it("a fetched /parameters value still turns on-chain back on", async () => {
    vi.stubEnv("VITE_ONCHAIN_PAYMENTS", undefined);
    const cfg = await import("./config");
    expect(cfg.onchainPaymentsEnabled()).toBe(false);
    cfg.applyPaymentRails({ onchain_payments_enabled: true });
    expect(cfg.onchainPaymentsEnabled()).toBe(true);
  });
});
