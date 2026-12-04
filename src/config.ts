import {
  CLAIM_FLOOR_SATS as GENERATED_CLAIM_FLOOR_SATS,
  PLEBLY_PARAMETERS_NETWORK as GENERATED_PARAMETERS_NETWORK,
} from "./generated/parameters";

export const PROPOSALS_REPO = "Plebly/proposals";
export const PROPOSALS_RAW = `https://raw.githubusercontent.com/${PROPOSALS_REPO}/main`;
export const PROPOSALS_API = `https://api.github.com/repos/${PROPOSALS_REPO}/contents/proposals`;

/** signet while testing; mainnet at launch */
export const BITCOIN_NETWORK =
  import.meta.env.VITE_BITCOIN_NETWORK || "signet";

function liveWorkersApi(network: string = BITCOIN_NETWORK): string {
  const n = network.toLowerCase();
  if (n === "mainnet" || n === "bitcoin") return "https://api.plebly.fund";
  return "https://api.signet.plebly.fund";
}

/**
 * Cloudflare Workers API.
 * Vite dev proxies `/workers-api` so localhost can call the live Worker
 * without CORS (production CORS does not allow 127.0.0.1).
 */
export const WORKERS_API =
  import.meta.env.VITE_WORKERS_API ||
  (import.meta.env.DEV && import.meta.env.MODE !== "test"
    ? "/workers-api"
    : liveWorkersApi());

function lightningFlagOn(value: string | undefined): boolean {
  return value === "1" || value === "true";
}

function lightningFlagOff(value: string | undefined): boolean {
  return value === "0" || value === "false";
}

/**
 * Show Lightning donate UI when mainnet/testnet.
 * Signet stays on-chain only (OpenNode is not signet escrow).
 * `VITE_LIGHTNING=0` hides LN on a mainnet build until OpenNode is on.
 * `VITE_LIGHTNING_TESTNET=1` / `VITE_LIGHTNING=1` are for testnet staging.
 */
function paymentFlag(value: string | undefined): boolean | null {
  if (value === "0" || value === "false") return false;
  if (value === "1" || value === "true") return true;
  return null;
}

/**
 * On-chain gifts. Unset stays on so tests keep today's donate pane.
 * The live build sets VITE_ONCHAIN_PAYMENTS=0. A fetched /claims/params
 * value replaces this.
 */
let onchainPayments = paymentFlag(import.meta.env.VITE_ONCHAIN_PAYMENTS) ?? true;

/**
 * Creator Lightning Address. Unset stays off. The live build sets
 * VITE_LIGHTNING_PAYMENTS=1. This is not the OpenNode flag.
 */
let lightningPayments = paymentFlag(import.meta.env.VITE_LIGHTNING_PAYMENTS) ?? false;

/**
 * SIGNET_ONLY. Null until the build or /parameters sets it.
 * On: signet coins, no real Lightning. Off: real Lightning.
 */
let signetOnly = paymentFlag(import.meta.env.VITE_SIGNET_ONLY);

export function onchainPaymentsEnabled(): boolean {
  return onchainPayments;
}

export function lightningPaymentsEnabled(): boolean {
  return lightningPayments;
}

/** On: the site is signet and gifts are not real bitcoin. Off: Lightning is real. */
export function signetOnlyMode(): boolean {
  if (signetOnly !== null) return signetOnly;
  if (BITCOIN_NETWORK.toLowerCase() !== "signet") return false;
  return !(lightningPaymentsEnabled() && !onchainPaymentsEnabled());
}

/** A payable listing has to name a Lightning Address while on-chain gifts are off. */
export function lightningAddressRequired(): boolean {
  return lightningPaymentsEnabled() && !onchainPaymentsEnabled();
}

export function applyPaymentRails(rails: {
  onchain_payments_enabled?: boolean;
  lightning_payments_enabled?: boolean;
  signet_only?: boolean;
}): void {
  if (typeof rails.signet_only === "boolean") {
    signetOnly = rails.signet_only;
    onchainPayments = rails.signet_only;
    lightningPayments = !rails.signet_only;
    return;
  }
  if (typeof rails.onchain_payments_enabled === "boolean") {
    onchainPayments = rails.onchain_payments_enabled;
  }
  if (typeof rails.lightning_payments_enabled === "boolean") {
    lightningPayments = rails.lightning_payments_enabled;
  }
}

/**
 * Creator Lightning Addresses are a donate rail of their own.
 * Signet stays hidden unless LIGHTNING_PAYMENTS is on.
 * This does not follow the OpenNode flag.
 */
export function creatorLightningUiAllowed(): boolean {
  if (lightningPaymentsEnabled()) return true;
  const n = BITCOIN_NETWORK.toLowerCase();
  return n === "mainnet" || n === "bitcoin" || n === "testnet";
}

export function lightningUiAllowed(): boolean {
  const n = BITCOIN_NETWORK.toLowerCase();
  if (n === "signet") return false;
  if (
    lightningFlagOff(import.meta.env.VITE_LIGHTNING) ||
    lightningFlagOff(import.meta.env.VITE_LIGHTNING_TESTNET)
  ) {
    return false;
  }
  if (
    lightningFlagOn(import.meta.env.VITE_LIGHTNING_TESTNET) ||
    lightningFlagOn(import.meta.env.VITE_LIGHTNING)
  ) {
    return true;
  }
  return n === "mainnet" || n === "bitcoin" || n === "testnet";
}

export const MEMPOOL_API = (() => {
  const n = BITCOIN_NETWORK.toLowerCase();
  if (n === "signet") return "https://mempool.space/signet/api";
  if (n === "testnet") return "https://mempool.space/testnet/api";
  return "https://mempool.space/api";
})();

/** Bech32 HRP for donate / payout addresses on this build. */
export function addressHrp(network: string = BITCOIN_NETWORK): "tb1" | "bc1" {
  const n = network.toLowerCase();
  if (n === "mainnet" || n === "bitcoin") return "bc1";
  return "tb1";
}

/** Human network label for UI copy. */
export function networkLabel(network: string = BITCOIN_NETWORK): string {
  const n = network.toLowerCase();
  if (n === "signet") return "signet";
  if (n === "testnet") return "testnet";
  return "mainnet";
}

/** Mempool.space web base (not API) for this build. */
export function mempoolWeb(network: string = BITCOIN_NETWORK): string {
  const n = network.toLowerCase();
  if (n === "signet") return "https://mempool.space/signet";
  if (n === "testnet") return "https://mempool.space/testnet";
  return "https://mempool.space";
}

export function escrowAddressMatchesNetwork(
  address: string,
  network: string = BITCOIN_NETWORK,
): boolean {
  const hrp = addressHrp(network);
  return new RegExp(`^${hrp}[a-z0-9]{20,90}$`, "i").test(address.trim());
}

/** Statuses that may solicit donations (must match workers proposal-escrow). */
export const FUNDABLE_STATUSES = new Set([
  "listed",
  "funding",
  "claimable",
  "declined_fundable",
]);

export function isFundableStatus(status: string): boolean {
  return FUNDABLE_STATUSES.has(String(status || "").trim());
}

/** Claimed / in_review may still accept sats while structured funding pools. */
export const POOLING_DONATE_STATUSES = new Set(["claimed", "in_review"]);

/** Mount Donate chrome when fundable or still pooling (escrow already allocated). */
export function isDonateChromeStatus(status: string): boolean {
  const s = String(status || "").trim();
  return FUNDABLE_STATUSES.has(s) || POOLING_DONATE_STATUSES.has(s);
}

export {
  CLAIM_FLOOR_SATS,
  CLAIM_BOND_SATS,
  CLAIM_CHECKPOINT_DAY,
  CLAIM_CHECKPOINT_GRACE_DAYS,
  CLAIM_PENDING_TTL_HOURS,
  CORE_ANNUAL_GAP_SATS,
  CLAIM_ABUSE_ESCALATION_THRESHOLD,
  IDENTITY_RELINK_COOLDOWN_DAYS,
  MAX_ACTIVE_CLAIMS,
  MAX_SITE_CLAIM_PRS_PER_DAY,
  MILESTONE_THRESHOLD_SATS,
  PLATFORM_FEE_PERCENT,
  RECLAIM_COOLDOWN_DAYS,
  SUBMISSION_FEE_SATS,
  PLEBLY_PARAMETERS_NETWORK,
} from "./generated/parameters";

/** Build-time network for parameters.json must match VITE_BITCOIN_NETWORK. */
export function expectedParametersNetwork(
  bitcoinNetwork: string = BITCOIN_NETWORK,
): "signet" | "mainnet" {
  const n = bitcoinNetwork.toLowerCase();
  // testnet staging shares the signet parameter overlay (tb1 / signet floors).
  if (n === "mainnet" || n === "bitcoin") return "mainnet";
  return "signet";
}

/**
 * Fail closed when generated parameters.json network disagrees with
 * VITE_BITCOIN_NETWORK (wrong claim floor / fee UX). Call from main + build.
 */
export function assertParametersNetwork(
  bitcoinNetwork: string = BITCOIN_NETWORK,
  generatedNetwork: string = GENERATED_PARAMETERS_NETWORK,
  claimFloor: number = GENERATED_CLAIM_FLOOR_SATS,
): void {
  const expected = expectedParametersNetwork(bitcoinNetwork);
  if (generatedNetwork !== expected) {
    throw new Error(
      `[plebly] parameters network mismatch: generated=${generatedNetwork} env=${bitcoinNetwork} (claim floor ${claimFloor})`,
    );
  }
}
