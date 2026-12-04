import { BITCOIN_NETWORK, signetOnlyMode } from "./config";
import { escapeHtml } from "./util";

/** True when the SPA build targets Bitcoin signet (test coins). */
export function isSignet(): boolean {
  return BITCOIN_NETWORK.toLowerCase() === "signet";
}

export const SIGNET_EXPLORER = "https://mempool.space/signet";

/** Public signet faucets — test coins only, never mainnet value. */
export const SIGNET_FAUCETS = [
  { label: "Alt Signet faucet", url: "https://signet25.bublina.eu.org/" },
  { label: "signetfaucet.com", url: "https://signetfaucet.com/" },
] as const;

export function signetFaucetLinksHtml(opts?: { className?: string }): string {
  if (!isSignet()) return "";
  const cls = opts?.className ? ` class="${escapeHtml(opts.className)}"` : "";
  const links = SIGNET_FAUCETS.map(
    (f) =>
      `<a href="${escapeHtml(f.url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(f.label)}</a>`,
  ).join('<span aria-hidden="true"> · </span>');
  return `<span${cls}>${links}</span>`;
}

/**
 * Persistent site chrome when on signet — every page, not only the hero badge.
 * Empty string on mainnet/testnet builds. Network-level facts only: escrow
 * sharing is per listing, so it is not claimed here.
 */
export function signetSiteBannerHtml(): string {
  if (!isSignet()) return "";
  if (!signetOnlyMode()) {
    return `<aside class="signet-banner" aria-label="Real Lightning">
    <div class="wrap-wide signet-banner-inner">
      <p class="signet-banner-text">
        <strong>Lightning</strong> pays real bitcoin to the builder. These gifts are not signet coins.
      </p>
    </div>
  </aside>`;
  }
  return `<aside class="signet-banner" aria-label="Signet test network">
    <div class="wrap-wide signet-banner-inner">
      <p class="signet-banner-text">
        <strong>Signet</strong> — test coins only, not mainnet. Coins here have no value.
      </p>
      <p class="signet-banner-links">
        <span class="signet-banner-links-label">Get free signet sats:</span>
        ${signetFaucetLinksHtml({ className: "signet-faucet-links" })}
        <span aria-hidden="true"> · </span>
        <a href="${SIGNET_EXPLORER}" target="_blank" rel="noreferrer noopener">Signet explorer</a>
      </p>
    </div>
  </aside>`;
}

/**
 * Compact note for donate / fee-pay surfaces.
 * Says nothing about shared escrow: whether an address is shared is per
 * listing (catalog `escrow_shared`), and the pages that know it show their
 * own note (home `sharedEscrowNoteHtml`, donate shared-count copy).
 */
export function signetPayNoteHtml(kind: "donate" | "fee" | "direct" = "donate"): string {
  if (!isSignet()) return "";
  if (!signetOnlyMode()) {
    if (kind === "fee") return "";
    return `<p class="donate-network-note signet-pay-note" role="status">This Lightning invoice is real bitcoin, not signet.</p>`;
  }
  const action =
    kind === "fee"
      ? "Pay fees from a <strong>signet</strong> wallet."
      : kind === "direct"
        ? "Pay from a <strong>signet</strong> wallet — mainnet payments will not reach this address."
        : "Donate from a <strong>signet</strong> wallet — mainnet payments will not credit this escrow.";
  return `<p class="donate-network-note signet-pay-note" role="status">
    ${action}
    Need coins?
    ${signetFaucetLinksHtml({ className: "signet-faucet-links" })}
  </p>`;
}

/** Short hero / page-header callout (home). */
export function signetHeroNoteHtml(): string {
  if (!isSignet()) return "";
  if (!signetOnlyMode()) {
    return `<p class="signet-hero-note" role="status">
    Gifts are real Lightning bitcoin, paid to the builder.
  </p>`;
  }
  return `<p class="signet-hero-note" role="status">
    Soft launch on <strong>signet</strong> (test network). Use a signet wallet;
    get coins from ${signetFaucetLinksHtml({ className: "signet-faucet-links" })}.
  </p>`;
}
