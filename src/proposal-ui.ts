import { isRenderedIn } from "./modal-a11y";
import {
  escrowAddressChunksHtml,
  escrowAddressCopiedHtml,
  escrowAddressSignetNoteHtml,
  renderEscrowAddressInto,
  showEscrowAddressCopied,
  showEscrowAddressCopyFailed,
} from "./escrow-address-display";
import QRCode from "qrcode";
import {
  authFetch,
  bindLoginHandlers,
  currentReturnPath,
  loginChoicesHtml,
} from "./auth";
import { claimModeHeroChipHtml } from "./claim-mode-ui";
import { listingPaysBuilder } from "./listing-route";
import {
  GIFT_SESSION_CHANGED_COPY,
  GIFT_SESSION_CHANGED_DIRECT_COPY,
  giftKey,
  linkGift,
  showGiftToast,
  surfaceGiftLinks,
} from "./gift-link";
import {
  fetchClaimStatus,
  isClosedToFundsStatus,
  isDirectProposal,
  isOpenToClaim,
  isTakenStatus,
} from "./builder";
import {
  applyCreditPreferencesToFields,
  bindCreditPreferenceGates,
  claimContributionWithRetry,
  claimFailureIsRetryable,
  creditPreferenceFieldsHtml,
  hasStoredCreditPreferences,
  loadStoredCreditPreferences,
  readCreditPreferences,
  recordContributionWithRetry,
  RECORD_PENDING_INDEX_COPY,
  RECORD_RETRY_STATUS_COPY,
  saveStoredCreditPreferences,
  syncStoredCreditPreferencesFromProfile,
  watchNewUtxos,
  type CreditPreferences,
} from "./funder-credit";
import { btnWithIcon, solidIcon } from "./icons";
import {
  BITCOIN_NETWORK,
  WORKERS_API,
  escrowAddressMatchesNetwork,
  isDonateChromeStatus,
  lightningUiAllowed,
  onchainPaymentsEnabled,
  networkLabel,
} from "./config";
import { signetPayNoteHtml } from "./signet";
import { openShareMenu, prefersNativeShare } from "./share-menu";
import {
  confirmCreatorLightning,
  createCreatorLightningInvoice,
  createEndowmentLightningInvoice,
  createLightningInvoice,
  fetchLightningStatus,
  fetchLightningSwap,
  lightningAmountError,
  lightningFeeHint,
  lightningLimits,
  lightningStatusSentence,
  weblnPay,
  type LightningStatus,
  type LightningSwapView,
} from "./lightning";
import { balanceAddressFor, watchConfirmedBalance } from "./mempool";
import { depKindLabel, pleblyDepHref } from "./propose-deps";
import { isSharedEscrow } from "./escrow-shared";
import { loadedCatalogRows } from "./github";
import { href, proposalHref, SITE_ORIGIN } from "./router";
import type { Proposal, ProposalMilestone } from "./types";
import { bindHashGate, hashGateHtml } from "./psbt-hash-gate";
import { isFreshLinkedOrgAdmin } from "./github-orgs-client";
import { avatarSlotHtml, orgAvatarSlotHtml } from "./profile-avatars";
import { EDITABLE_PROPOSAL_STATUSES } from "./types";
import { escrowAddressText, isDonateBlocked, isCatalogDonateBlocked, isClaimViewDonateAllowed } from "./next-action";
import type { ClaimViewForDonate } from "./next-action";
import { DONATE_PAUSED_LINE } from "./donate-closed-note";
import type { GithubOrgAttestation } from "./types";
import {
  bitcoinUri,
  escapeHtml,
  formatDate,
  formatSats,
  formatTimeAhead,
  linkifyText,
  parseDateValue,
  themeQrColors,
  timeAgoHtml,
} from "./util";
import { displayIdentity } from "./display-names";

export { bitcoinUri };

const MEMPOOL_WEB =
  BITCOIN_NETWORK === "signet"
    ? "https://mempool.space/signet"
    : BITCOIN_NETWORK === "testnet"
      ? "https://mempool.space/testnet"
    : "https://mempool.space";

const DONATE_PRESETS_SATS = [10_000, 50_000, 100_000, 500_000];
/** Invoice presets. Escrow credit waits for OpenNode chain sweep (≥0.002 BTC). */
const LN_PRESETS_SATS = [25_000, 50_000, 100_000, 500_000];

export type DonateBindOpts = {
  address: string;
  proposalId: string | null;
  proposalPath: string;
  proposalTitle?: string;
  /** Project funder credit flow (default) vs endowment (anonymous, dedicated LN path). */
  mode?: "project" | "endowment";
  signedIn?: boolean;
  onAuthed?: () => void;
  onCreditLinked?: () => void;
  /** Confirmed escrow balance when the page loaded (for live funding updates). */
  initialBalance?: number | null;
  claimFloorSats?: number;
  targetSats?: number | null;
  /** Called when confirmed escrow balance changes (updates funding bar). */
  onBalanceUpdate?: (balance: number) => void;
  /** Catalog escrow_shared: never poll the shared address balance. */
  escrowShared?: boolean;
  /** Account default prefs (skip credit step when present). */
  creditPrefs?: CreditPreferences | null;
  /** Override UTXO poll interval (tests use a short value). */
  utxoPollMs?: number;
  /** Override confirmed-balance poll interval (tests use a short value). */
  balancePollMs?: number;
  /** Pay-to listing. Do not poll the address balance; that is the builder's wallet. */
  direct?: boolean;
};

/** Hard-label beside Donate/escrow address — mirrors claim-bond feePay contrast. */
/**
 * Signed-out Donate line above the escrow address, before they send.
 * Shared address (isSharedEscrow: fails toward shared): rows there can't take
 * a session refund route, so the line doesn't promise one.
 */
export const DONATE_SIGNED_OUT_UNIQUE_COPY =
  "Sign in before you send to get funder credit and a refund route. Anonymous gifts can only be refunded by signing a message from the sending address, which exchanges and some wallets can't do.";

/**
 * Signed-out donors on a shared escrow address (isSharedEscrow): the single
 * sign-in note there (count and refund route in one; no separate route line).
 */
export const DONATE_SHARED_COUNT_COPY =
  "Sign in before you send so your gift counts toward this proposal. Gifts sent without signing in are held in escrow but won't show in the total, and refunds need a signed message from the sending address, which exchanges and some wallets can't do.";

export function donateSharedCountCopy(o: { signedIn: boolean; shared: boolean }): string | null {
  return !o.signedIn && o.shared ? DONATE_SHARED_COUNT_COPY : null;
}

function donateSharedCountHtml(o: { signedIn: boolean; shared: boolean }): string {
  const copy = donateSharedCountCopy(o);
  return copy
    ? `<p class="donate-shared-count muted" id="donate-shared-count" role="note">${escapeHtml(copy)}</p>`
    : "";
}

/**
 * Signed-out donors on a unique address only. A shared address has one note,
 * DONATE_SHARED_COUNT_COPY; signed-in donors see nothing here.
 */
export function donateRefundRouteCopy(o: {
  signedIn: boolean;
  shared: boolean;
  direct?: boolean;
}): string | null {
  if (o.signedIn || o.shared || o.direct) return null;
  return DONATE_SIGNED_OUT_UNIQUE_COPY;
}

function donateRefundRouteHtml(o: { signedIn: boolean; shared: boolean }): string {
  const copy = donateRefundRouteCopy(o);
  if (!copy) return "";
  // Plain text: no link (the signed-refund form isn't reachable signed out).
  return `<p class="donate-refund-route muted" id="donate-refund-route" role="note">${escapeHtml(copy)}</p>`;
}

function donateEscrowHardLabelHtml(direct = false): string {
  const net = networkLabel();
  if (direct) {
    return `<p class="fee-pay-bond-label" id="donate-escrow-label">PAY THE BUILDER</p>
    <p class="fee-pay-bond-contrast" id="donate-escrow-contrast">Send on <strong>${escapeHtml(net)}</strong>. Signed by that address. Donors pay the builder.</p>`;
  }
  return `<p class="fee-pay-bond-label" id="donate-escrow-label">DONATE / ESCROW ADDRESS</p>
    <p class="fee-pay-bond-contrast" id="donate-escrow-contrast">Send any amount here on <strong>${escapeHtml(net)}</strong>. Not claim bond · not payout.</p>`;
}

function donateCreditStepHtml(signedIn: boolean): string {
  if (!signedIn) {
    const onchainOn = onchainPaymentsEnabled();
    return `<section class="donate-step" data-donate-step="credit" id="donate-step-credit">
      <div class="donate-panel-head">
        <h2 class="donate-title" id="donate-modal-title">${onchainOn ? "Get credit for this donation" : "Sign in to pay"}</h2>
        <p class="donate-lede">${
          onchainOn
            ? "Sign in to appear on the funder list and get updates. Amounts stay private unless you opt in."
            : "A Lightning invoice needs an account. The gift is real bitcoin."
        }</p>
      </div>
      <aside class="donate-credit-advisory" role="note">
        <p>${
          onchainOn
            ? `Anonymous gifts still fund the project. <button type="button" class="donate-credit-signin" id="donate-credit-signin-credit">Sign in now</button> if you want credit — gifts stay anonymous once sent.`
            : `Sign in to pay the Lightning Address.`
        }</p>
      </aside>
      <div class="donate-credit-login donate-credit-choices">
        ${loginChoicesHtml(undefined, currentReturnPath())}
        ${
          onchainOn
            ? `<button type="button" class="btn ghost donate-credit-anon" id="donate-credit-continue">Continue anonymously</button>`
            : ""
        }
        <p class="builder-msg" id="donate-credit-login-msg" hidden></p>
      </div>
    </section>`;
  }
  return `<section class="donate-step" data-donate-step="credit" id="donate-step-credit">
    <div class="donate-panel-head">
      <p class="donate-step-kicker">Step 1 of 2</p>
      <h2 class="donate-title" id="donate-modal-title">Funder credit</h2>
      <p class="donate-lede">How you appear on the funder list. Amounts stay private unless you opt in.</p>
    </div>
    ${creditPreferenceFieldsHtml({ idPrefix: "donate-credit" })}
    <div class="donate-step-actions">
      <button type="button" class="btn" id="donate-credit-continue">Continue to payment</button>
    </div>
  </section>`;
}

function donatePayStepHtml(
  addr: string,
  networkNote: string,
  onchainPresets: string,
  lnPresets: string,
  signedIn: boolean,
  opts?: { endowment?: boolean; shared?: boolean; direct?: boolean; creatorLn?: string },
): string {
  const endowment = Boolean(opts?.endowment);
  const direct = Boolean(opts?.direct);
  const creatorLn = String(opts?.creatorLn || "").trim();
  const onchainOn = onchainPaymentsEnabled();
  // One sign-in note per modal: the anonymous-credit line shows only when no
  // shared-count or refund-route note is on the pay step.
  const noteOpts = { signedIn, shared: Boolean(opts?.shared), direct };
  const otherSignInNote =
    !endowment && Boolean(donateSharedCountCopy(noteOpts) || donateRefundRouteCopy(noteOpts));
  const head = `<div class="donate-panel-head">
      ${signedIn ? `<p class="donate-step-kicker">Step 2 of 2</p>` : ""}
      <h2 class="donate-title" id="donate-pay-title">${
        endowment ? "Donate to the endowment" : "Donate"
      }</h2>
      ${
        signedIn
          ? `<p class="donate-credit-summary muted" id="donate-credit-summary" hidden></p>
             <button type="button" class="donate-credit-edit" id="donate-credit-edit">Change credit preferences</button>${
               !onchainOn && direct
                 ? ""
                 : `
             <label class="donate-amount-label" for="donate-legal-name">Legal name for tax receipt (optional)</label>
             <input id="donate-legal-name" class="donate-amount" type="text" maxlength="120" autocomplete="name" />
             <p class="muted donate-legal-hint">Private. Used for a receipt after confirmation.</p>`
             }`
          : !onchainOn
            ? `<aside class="donate-credit-advisory" role="note">
               <p>Sign in to pay the Lightning Address.</p>
             </aside>`
            : otherSignInNote
            ? ""
            : `<aside class="donate-credit-advisory" role="note">
               <p>Giving anonymously. <button type="button" class="donate-credit-signin" id="donate-credit-signin">Sign in now</button> if you want credit.</p>
             </aside>`
      }
    </div>`;
  const payNote =
    !onchainOn && creatorLn && BITCOIN_NETWORK === "signet"
      ? `<p class="donate-network-note" role="status">This Lightning invoice is real bitcoin, not signet.</p>`
      : networkNote;
  if (!onchainOn && !creatorLn) {
    return `<section class="donate-step" data-donate-step="pay" id="donate-step-pay" hidden>
      <div class="donate-panel-head">
        <h2 class="donate-title" id="donate-pay-title">Donate</h2>
        <p class="donate-lede">This project can't take gifts yet. The builder hasn't added a Lightning Address.</p>
      </div>
    </section>`;
  }
  const lnIntro = creatorLn
    ? "Pay the builder's Lightning Address."
    : endowment
      ? "Paid straight to the builder's Lightning Address."
      : "Paid straight to the builder's Lightning Address.";
  const creditBlock = endowment
    ? ""
    : `<div class="donate-credit-link" id="donate-credit">
      <div id="donate-credit-status" class="donate-credit-status" aria-live="polite" hidden></div>
      <div id="donate-credit-claim" class="donate-credit-claim" hidden></div>
    </div>`;

  return `<section class="donate-step" data-donate-step="pay" id="donate-step-pay" hidden>
    ${head}
    ${payNote}
    <div class="donate-rails" role="tablist" aria-label="How to donate">
      ${
        onchainOn
          ? `<button type="button" class="donate-rail active" role="tab" aria-selected="true" data-tab="onchain" id="donate-rail-onchain">
        <span class="donate-rail-kicker">Bitcoin</span>
        <span class="donate-rail-name">On-chain</span>
      </button>`
          : ""
      }
      ${
        direct && !creatorLn
          ? ""
          : `<button type="button" class="donate-rail${onchainOn ? "" : " active"}" role="tab" aria-selected="${onchainOn ? "false" : "true"}" data-tab="lightning" id="donate-rail-lightning">
        <span class="donate-rail-kicker">Lightning</span>
        <span class="donate-rail-name">Invoice</span>
      </button>`
      }
    </div>

    ${onchainOn ? `<div class="donate-pane donate-pane-onchain" data-pane="onchain" role="tabpanel" aria-labelledby="donate-rail-onchain">
      <div class="donate-pay-notes">
          ${endowment || direct ? "" : donateSharedCountHtml({ signedIn, shared: Boolean(opts?.shared) })}
          ${endowment || direct ? "" : donateRefundRouteHtml({ signedIn, shared: Boolean(opts?.shared) })}
          ${
            otherSignInNote
              ? `<p class="donate-note-signin"><button type="button" class="donate-credit-signin" id="donate-credit-signin">Sign in</button></p>`
              : ""
          }
      </div>
      <div class="donate-pay-layout">
        <div class="donate-qr-wrap">
          <img class="donate-qr" id="donate-qr" alt="QR code for donation address" width="168" height="168" />
        </div>
        <div class="donate-pay-fields">
          <label class="donate-amount-label" for="donate-amount">Amount (optional, sats)</label>
          <div class="donate-amount-row">
            <input id="donate-amount" class="donate-amount mono" type="number" min="0" step="1000" placeholder="Any amount" />
          </div>
          <div class="donate-presets">${onchainPresets}</div>
          ${donateEscrowHardLabelHtml(direct)}
          <div class="donate-address-block" data-escrow-address-block>
          <code class="donate-address mono escrow-addr" id="donate-address" title="${escapeHtml(addr)}">${escrowAddressChunksHtml(addr)}</code>
          ${escrowAddressSignetNoteHtml()}
          <div class="donate-actions">
            <button type="button" class="btn donate-copy" id="donate-copy" data-copy="${escapeHtml(addr)}">Copy address</button>
            <a class="btn ghost donate-wallet" id="donate-wallet" href="${escapeHtml(bitcoinUri(addr))}">Open wallet</a>
          </div>
          ${escrowAddressCopiedHtml(direct ? "Copied." : undefined)}
          </div>
          <a class="donate-explorer-link" href="${escapeHtml(`${MEMPOOL_WEB}/address/${encodeURIComponent(addr)}`)}" target="_blank" rel="noreferrer noopener">View on explorer</a>
        </div>
      </div>
      <p class="donate-watch-hint muted" id="donate-watch-hint">${
        direct
          ? "Link the transaction after you send."
          : "Payment is detected automatically."
      }</p>
      ${
        direct
          ? `<div class="donate-link-gift" id="donate-link-gift">
        <label class="donate-amount-label" for="donate-link-txid">Transaction id</label>
        <input id="donate-link-txid" class="donate-amount mono" maxlength="64" spellcheck="false" autocomplete="off" placeholder="64 hex characters" />
        <label class="donate-amount-label" for="donate-link-vout">Output</label>
        <input id="donate-link-vout" class="donate-amount mono" type="number" min="0" step="1" value="0" />
        <button type="button" class="btn" id="donate-link-submit">Link this payment</button>
      </div>`
          : ""
      }
      <p class="donate-watch-unavailable" id="donate-watch-unavailable" role="status" hidden>${
        direct
          ? "Can't check deposits right now. If you've already sent, link the transaction. This page can't attach it to your account until then."
          : DONATE_WATCH_UNAVAILABLE_COPY
      }</p>
      <p class="donate-confirm-status" id="donate-confirm-status" aria-live="polite" hidden></p>
    </div>` : ""}

    <div class="donate-pane" data-pane="lightning" role="tabpanel" aria-labelledby="donate-rail-lightning"${creatorLn ? ` data-creator-ln="${escapeHtml(creatorLn)}"` : ""}${onchainOn ? " hidden" : ""}>
      <div id="donate-ln-ready" hidden>
        <p class="donate-pane-intro">${lnIntro}</p>
        ${
          creatorLn
            ? `<p class="donate-ln-address">Lightning Address <code class="mono" id="donate-ln-address">${escapeHtml(creatorLn)}</code></p>`
            : ""
        }
        <p class="donate-ln-login muted" id="donate-ln-login" hidden>
          Sign in to create a Lightning invoice.${onchainOn ? " On-chain works without an account." : ""}
          <button type="button" class="donate-credit-signin" id="donate-ln-signin">Sign in</button>
        </p>
        <div id="donate-ln-compose">
          <p class="donate-ln-limits muted" id="donate-ln-limits" hidden></p>
          <label class="donate-amount-label" for="donate-ln-amount">Amount (sats)</label>
          <div class="donate-amount-row">
            <input id="donate-ln-amount" class="donate-amount mono" type="number" min="1" step="1000" placeholder="Amount" />
          </div>
          <div class="donate-presets donate-ln-presets">${lnPresets}</div>
          <p class="donate-ln-fee muted" id="donate-ln-fee" hidden></p>
          <div class="donate-actions donate-ln-create-row">
            <button type="button" class="btn" id="donate-ln-create">Create Lightning invoice</button>
          </div>
        </div>
        <div class="donate-ln-invoice" id="donate-ln-invoice" hidden>
          <p class="donate-ln-amount-echo" id="donate-ln-amount-echo" hidden></p>
          <div class="donate-pay-layout">
            <div class="donate-qr-wrap donate-qr-wrap-ln">
              <img class="donate-qr" id="donate-ln-qr" alt="QR code for Lightning invoice" width="168" height="168" />
            </div>
            <div class="donate-pay-fields">
              <code class="donate-address mono" id="donate-ln-bolt11"></code>
              <div class="donate-actions">
                <button type="button" class="btn donate-copy" id="donate-ln-copy">Copy invoice</button>
                <button type="button" class="btn ghost" id="donate-ln-webln" hidden>Pay with WebLN</button>
              </div>
            </div>
          </div>
          <p class="donate-ln-status" id="donate-ln-status" aria-live="polite"></p>
          <div class="donate-ln-receipt" id="donate-ln-receipt" hidden>
            <p class="donate-credit-seen">${direct ? "Save this payment id:" : "Save this payment id for refunds:"}</p>
            <code class="donate-address mono" id="donate-ln-swap-id"></code>
            <div class="donate-actions">
              <button type="button" class="btn" id="donate-ln-copy-swap">Copy payment id</button>
            </div>
          </div>
          <button type="button" class="btn ghost donate-ln-new" id="donate-ln-new" hidden>New Lightning invoice</button>
        </div>
        <p class="donate-ln-error error" id="donate-ln-error" hidden></p>
      </div>
      <div id="donate-ln-unavailable" class="donate-ln-unavailable">
        <p class="donate-ln-wait muted" id="donate-ln-wait">Checking availability…</p>
      </div>
    </div>

    ${creditBlock}
  </section>`;
}

function readLegalName(panel: ParentNode): string | undefined {
  const raw = panel.querySelector<HTMLInputElement>("#donate-legal-name")?.value || "";
  const cleaned = raw.trim();
  return cleaned ? cleaned.slice(0, 120) : undefined;
}

function creditSummaryText(prefs: CreditPreferences): string {
  if (prefs.anonymous || !prefs.public_credit) {
    return "Credit preference: anonymous (identity hidden).";
  }
  return prefs.show_amount
    ? "Credit preference: public identity + amount."
    : "Credit preference: public identity, amount hidden.";
}

export function formatProposalDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export {
  projectOutcomeHtml,
  proposalCurrentStep,
  proposalStepperHtml,
  statusClass,
  statusLabel,
  statusPillHtml,
  type ProposalStep,
} from "./proposal-status-ui";

import { fundingBarTrackHtml } from "./proposal-funding-bar";
import { refundSignHtml } from "./refund-sign";

/** Confirmed-balance line in the donate panel. Escrow keeps the escrow word. */
export function donateBalanceStatus(
  balance: number,
  previous: number,
  direct = false,
): string {
  const delta = balance - previous;
  if (delta > 0) {
    return direct
      ? `Confirmed · ${formatSats(delta)} added · ${formatSats(balance)} with the builder.`
      : `Confirmed · ${formatSats(delta)} added · escrow ${formatSats(balance)}`;
  }
  return direct
    ? `The builder's balance is now ${formatSats(balance)}.`
    : `Escrow balance is now ${formatSats(balance)}.`;
}

/** Shown while the first UTXO read has failed: no credit promise, by design. */
export const DONATE_WATCH_UNAVAILABLE_COPY =
  "Can't check deposits right now. If you've already sent, the escrow balance will update once it confirms, but this page can't link it to your account.";

export {
  fundingBarScale,
  fundingBarTrackHtml,
  fundingProgressHtml,
  fundingTargetSats,
  isPastFundingTarget,
  overfundRatioLabel,
  directGiftMeterHtml,
  proposalFundingBarHtml,
  updateProposalFundingBar,
  type FundingBarMarker,
  type FundingProgressContext,
} from "./proposal-funding-bar";

export {
  bindStructuredFunding,
  branchSignoffStageLabel,
  structuredFundingBodyHtml,
  structuredFundingPanelHtml,
  structuredFundingStageSentence,
  structureOutRoleLabel,
  voidReasonLabel,
  STRUCTURED_FUNDING_KNOWN_STATES,
  type StructuredFundingView,
} from "./proposal-structured-funding";

/** Lifecycle banners: funding window, milestones grace, keyholder stall, ballot. */
function lifecycleBanner(k: string, body: string, cls = ""): string {
  return `<div class="lifecycle-banner${cls ? ` ${cls}` : ""}" role="status"><span class="lifecycle-k">${k}</span><p>${body}</p></div>`;
}

function fundingWindowBanner(p: Proposal): string {
  if (!p.funding_window_ends_at) return "";
  const end = new Date(p.funding_window_ends_at);
  if (Number.isNaN(end.getTime())) return "";
  const days = Math.ceil((end.getTime() - Date.now()) / 86400_000);
  if (days >= 0 && days <= 30) {
    return lifecycleBanner(
      "Funding window",
      `${days} day${days === 1 ? "" : "s"} remaining`,
    );
  }
  if (days < 0 && ["listed", "funding", "declined_fundable"].includes(String(p.status))) {
    return lifecycleBanner("Funding window", "Window ended", "lifecycle-warn");
  }
  return "";
}

function milestonesBanner(p: Proposal, balance?: number | null): string {
  if (p.milestones_due_at && !p.milestones.length) {
    const due = new Date(p.milestones_due_at);
    if (!Number.isNaN(due.getTime())) {
      const overdue = Date.now() > due.getTime();
      return lifecycleBanner(
        "Milestones",
        overdue
          ? listingPaysBuilder(p)
            ? "This project still needs a milestone list."
            : "This project needs a milestone list before it can pay out."
          : `Milestones due by ${formatDate(due)}`,
        overdue ? "lifecycle-warn" : "",
      );
    }
  }
  if (!p.milestones.length && balance != null && balance >= 1_000_000) {
    return lifecycleBanner("Milestones", "This project needs a milestone list.");
  }
  return "";
}

/** At most one banner. Priority: stall → open vote/refund → funding window → milestones. */
export function proposalLifecycleBannersHtml(
  p: Proposal,
  balance?: number | null,
): string {
  if (p.release_blocked_reason && !listingPaysBuilder(p)) {
    const seats = (p.release_blocked_seats || [])
      .filter((n) => n >= 1 && n <= 5)
      .map((n) => `seat ${n}`);
    const seatLine = seats.length ? ` Unsigned: ${seats.join(", ")}.` : "";
    return lifecycleBanner(
      "Release stalled",
      `${escapeHtml(p.release_blocked_reason)}${escapeHtml(seatLine)}`,
      "lifecycle-stall",
    );
  }
  if (
    listingPaysBuilder(p) &&
    (String(p.status) === "abandoned_vote" ||
      String(p.status) === "underfunded" ||
      String(p.status) === "refunding" ||
      String(p.status) === "redirect_pending" ||
      String(p.status) === "redirected")
  ) {
    return lifecycleBanner(
      "Paid",
      "Donors paid the builder.",
    );
  }
  if (String(p.status) === "abandoned_vote") {
    return lifecycleBanner(
      "Vote open",
      "Donors are voting: extend, refund, or move remaining funds.",
    );
  }
  if (String(p.status) === "underfunded") {
    if (balance != null && balance > 0) {
      return lifecycleBanner(
        "Vote open",
        "Funding ended short. Donors are voting: extend, refund, or move remaining funds.",
      );
    }
    return lifecycleBanner(
      "Underfunded",
      "Funding ended before this project could open.",
      "lifecycle-warn",
    );
  }
  if (String(p.status) === "refunding") {
    return lifecycleBanner(
      "Refunding",
      `Add a refund address below. Track it in <a href="${href("/account", "?tab=funds")}">Account</a>.`,
      "lifecycle-warn",
    );
  }
  if (
    String(p.status) === "redirect_pending" ||
    String(p.status) === "redirected"
  ) {
    const target = String(
      (p as Proposal & { redirect_to?: string }).redirect_to || "",
    ).trim();
    const label =
      String(p.status) === "redirected" ? "Redirected" : "Redirect pending";
    return lifecycleBanner(
      label,
      `Donors voted to move remaining funds${
        target ? ` to <code class="mono">${escapeHtml(target)}</code>` : ""
      }.`,
      "lifecycle-warn",
    );
  }
  return fundingWindowBanner(p) || milestonesBanner(p, balance);
}


function copyBtn(value: string, label: string): string {
  return `<button type="button" class="copy-btn" data-copy="${escapeHtml(value)}" title="Copy ${escapeHtml(label)}">Copy</button>`;
}

function shortMiddle(value: string): string {
  const v = value.trim();
  if (v.length <= 18) return v;
  return `${v.slice(0, 8)}…${v.slice(-6)}`;
}

/** Truncated id plus an icon that copies the full value. */
function idWithCopy(value: string, label: string): string {
  const full = value.trim();
  return `<span class="structured-id"><code class="mono" title="${escapeHtml(full)}">${escapeHtml(shortMiddle(full))}</code><button type="button" class="copy-btn copy-btn-icon" data-copy="${escapeHtml(full)}" title="Copy ${escapeHtml(label)}" aria-label="Copy ${escapeHtml(label)}">${solidIcon("copy")}</button></span>`;
}

function explorerLink(href: string, label: string): string {
  return `<a class="explorer-link" href="${escapeHtml(href)}" target="_blank" rel="noreferrer noopener">${escapeHtml(label)}</a>`;
}

/** Compact control that opens the donate modal (lives in the actions group). */
export function donateTriggerHtml(): string {
  return `<button type="button" class="btn donate-open-btn" id="donate-open" data-open-donate>${btnWithIcon("bitcoin-sign", "Donate")}</button>`;
}

/** Sticky mobile CTA — same open handler as #donate-open via data-open-donate. */
export function donateMobileCtaHtml(): string {
  return `<div class="proposal-mobile-cta">
    <button type="button" class="btn donate-open-btn" data-open-donate>${btnWithIcon("bitcoin-sign", "Donate")}</button>
  </div>`;
}

/** Absolute canonical URL for sharing a project page. */
export function proposalShareUrl(repoPath: string, id?: string | null): string {
  return new URL(proposalHref(repoPath, id), SITE_ORIGIN).toString();
}

/** Single Share control — destinations live in the share sheet / OS share. */
export function shareSlotHtml(
  title: string,
  repoPath: string,
  id?: string | null,
): string {
  const url = proposalShareUrl(repoPath, id);
  const text = `${title}: fund open Bitcoin work on Plebly`;
  return `<div class="proposal-share-slot">
    <button type="button" class="btn ghost proposal-share-btn" data-share="native" data-share-url="${escapeHtml(url)}" data-share-title="${escapeHtml(title)}" data-share-text="${escapeHtml(text)}">${btnWithIcon("share-nodes", "Share")}</button>
  </div>`;
}

export function bindShareButtons(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-share="native"]').forEach((el) => {
    if (el.dataset.shareBound === "1") return;
    el.dataset.shareBound = "1";
    el.addEventListener("click", async (ev) => {
      ev.preventDefault();
      const url = el.dataset.shareUrl;
      if (!url) return;
      const shareTitle = el.dataset.shareTitle || "Plebly";
      const shareText = el.dataset.shareText || shareTitle;
      const payload = { title: shareTitle, text: shareText, url };
      if (prefersNativeShare()) {
        try {
          await navigator.share(payload);
          return;
        } catch (error) {
          if ((error as Error).name === "AbortError") return;
          // Fall through to desktop menu when the OS sheet fails.
        }
      }
      await openShareMenu(payload);
    });
  });
}

/** Full donate flow inside a modal shell. */
export function proposalReceiveAddress(
  p:
    | {
        funding_route?: string | null;
        pay_to_address?: string | null;
        pay_to_verified?: boolean | null;
        escrow_address?: string | null;
      }
    | null
    | undefined,
): string {
  if (!p) return "";
  if (listingPaysBuilder(p)) {
    if (p.pay_to_verified !== true) return "";
    return String(p.pay_to_address || "").trim();
  }
  return String(p.escrow_address || "").trim();
}

export function donateModalHtml(
  p: Proposal,
  opts?: { signedIn?: boolean },
): string {
  const unverified =
    listingPaysBuilder(p) &&
    p.pay_to_verified !== true &&
    Boolean(String(p.pay_to_address || "").trim());
  if (!unverified && !proposalReceiveAddress(p)) return "";
  // Catalog-only blocking for static HTML; claim-view check happens at runtime
  if (isCatalogDonateBlocked(p)) return "";
  return `<div class="site-modal donate-modal" id="donate-modal" hidden${donateModalOwnerAttrs(p)}>
    <div class="site-modal-backdrop" data-close-donate tabindex="-1" aria-hidden="true"></div>
    <div class="site-modal-card donate-modal-card" role="dialog" aria-modal="true" aria-labelledby="donate-modal-title">
      <button type="button" class="site-modal-close" id="donate-close" aria-label="Close">${solidIcon("xmark")}</button>
      ${donatePanelHtml(p, opts)}
    </div>
  </div>`;
}

function donatePresetButtons(): { onchain: string; ln: string } {
  return {
    onchain: DONATE_PRESETS_SATS.map(
      (sats) =>
        `<button type="button" class="donate-preset" data-rail="onchain" data-sats="${sats}">${formatSats(sats)}</button>`,
    ).join(""),
    ln: LN_PRESETS_SATS.map(
      (sats) =>
        `<button type="button" class="donate-preset" data-rail="ln" data-sats="${sats}">${formatSats(sats)}</button>`,
    ).join(""),
  };
}

/** Multi-step donate wizard: credit preferences, then payment rails. */
export function donatePanelHtml(
  p: Proposal,
  opts?: { signedIn?: boolean },
): string {
  const direct = listingPaysBuilder(p);
  const creatorLn = (p.lightning_address || "").trim();
  if (direct && p.pay_to_verified !== true && p.pay_to_address) {
    return `<div class="donate-panel" id="donate"><p class="donate-lede">This pay-to is not shown. The signature does not match this listing.</p></div>`;
  }
  if (direct && !p.pay_to_address && !creatorLn) {
    return `<div class="donate-panel" id="donate"><p class="donate-lede">A pay-to address opens when a builder is awarded. Donors pay that builder.</p></div>`;
  }
  const addr = direct ? p.pay_to_address || "" : p.escrow_address || "";
  if (!addr && !(direct && creatorLn)) return "";
  const signedIn = Boolean(opts?.signedIn);
  const networkNote = signetPayNoteHtml(direct ? "direct" : "donate");
  const presets = donatePresetButtons();

  return `<div class="donate-panel" id="donate" data-donate-step="credit">
    ${donateCreditStepHtml(signedIn)}
    ${donatePayStepHtml(addr, networkNote, presets.onchain, presets.ln, signedIn, {
      shared: isSharedEscrow(p, loadedCatalogRows()),
      direct,
      creatorLn,
    })}
  </div>`;
}

/**
 * Endowment size + progress toward goal — same track as project funding bars.
 * When goal is unset (0), shows balance only.
 */
export function endowmentMeterHtml(
  currentSats: number,
  goalSats: number,
  opts?: { size?: "card" | "hero" },
): string {
  const current = Math.max(0, Math.floor(Number(currentSats) || 0));
  const goal = Math.max(0, Math.floor(Number(goalSats) || 0));
  const size = opts?.size === "hero" ? "hero" : "card";
  if (goal <= 0) {
    return `<div class="endowment-meter endowment-meter-${size}">
      <p class="endowment-meter-figures">
        <span class="endowment-meter-current mono">${escapeHtml(formatSats(current))}</span>
      </p>
    </div>`;
  }
  const met = current >= goal;
  const status =
    size === "hero" && met
      ? `<p class="endowment-meter-top"><span class="claimable">Goal met</span></p>`
      : "";
  return `<div class="endowment-meter endowment-meter-${size}">
    ${status}
    <p class="endowment-meter-figures mono">
      <span class="endowment-meter-current">${escapeHtml(current.toLocaleString("en-US"))}</span>
      <span class="endowment-meter-goal">/ ${escapeHtml(formatSats(goal))}</span>
    </p>
    ${fundingBarTrackHtml(current, goal, "progress", goal)}
  </div>`;
}

/** Endowment donate panel — credit step + payment rails (same shell as projects). */
export function endowmentDonatePanelHtml(
  address: string,
  opts?: { signedIn?: boolean },
): string {
  const addr = address.trim();
  if (!addr) return "";
  const signedIn = Boolean(opts?.signedIn);
  const networkNote = signetPayNoteHtml("donate");
  const presets = donatePresetButtons();
  return `<div class="donate-panel" id="donate" data-donate-step="credit" data-donate-mode="endowment">
    ${donateCreditStepHtml(signedIn)}
    ${donatePayStepHtml(addr, networkNote, presets.onchain, presets.ln, signedIn, {
      endowment: true,
    })}
  </div>`;
}

/** Endowment donate flow in the same modal shell as project donations. */
export function endowmentDonateModalHtml(
  address: string,
  opts?: { signedIn?: boolean },
): string {
  const panel = endowmentDonatePanelHtml(address, opts);
  if (!panel) return "";
  return `<div class="site-modal donate-modal" id="donate-modal" data-donate-scope="endowment" hidden>
    <div class="site-modal-backdrop" data-close-donate tabindex="-1" aria-hidden="true"></div>
    <div class="site-modal-card donate-modal-card" role="dialog" aria-modal="true" aria-labelledby="donate-modal-title">
      <button type="button" class="site-modal-close" id="donate-close" aria-label="Close">${solidIcon("xmark")}</button>
      ${panel}
    </div>
  </div>`;
}

async function bindOnchainDonate(
  panel: Element,
  address: string,
): Promise<void> {
  const amountInput = panel.querySelector<HTMLInputElement>("#donate-amount");
  const copyBtnEl = panel.querySelector<HTMLButtonElement>("#donate-copy");

  // Address, copy target, QR and wallet link all come from one place.
  syncDonateModalEscrow(address, panel);
  await donateQrPending.get(panel);
  // Re-binds (every Donate open calls bindDonatePanel) must not stack
  // listeners: they used to each close over their own, possibly stale, address.
  if (panel.hasAttribute("data-onchain-bound")) return;
  panel.setAttribute("data-onchain-bound", "1");

  const onchainPresets = () =>
    panel.querySelectorAll<HTMLButtonElement>('.donate-preset[data-rail="onchain"]');

  /** Highlight a preset only when the input matches it; otherwise none (implicit any). */
  const syncPresetActive = (sats: number | null) => {
    onchainPresets().forEach((btn) => {
      const preset = Number(btn.dataset.sats);
      btn.classList.toggle(
        "active",
        sats != null && Number.isFinite(preset) && preset === sats,
      );
    });
  };

  amountInput?.addEventListener("input", () => {
    const n = Number(amountInput.value);
    const sats = Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    syncPresetActive(sats);
    void renderDonatePaymentTargets(panel);
  });

  onchainPresets().forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.sats ?? "";
      if (!raw) return;
      const sats = Number(raw);
      if (!Number.isFinite(sats) || sats <= 0) return;
      if (amountInput) amountInput.value = String(Math.floor(sats));
      syncPresetActive(Math.floor(sats));
      void renderDonatePaymentTargets(panel);
    });
  });

  copyBtnEl?.addEventListener("click", async () => {
    // Exactly the address on screen (data-copy is synced with #donate-address
    // by syncDonateModalEscrow and cleared when Donate is blocked).
    const value = copyBtnEl.getAttribute("data-copy") || "";
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      showEscrowAddressCopied(copyBtnEl);
      const prev = copyBtnEl.textContent;
      copyBtnEl.textContent = "Copied";
      copyBtnEl.classList.add("copied");
      setTimeout(() => {
        copyBtnEl.textContent = prev;
        copyBtnEl.classList.remove("copied");
      }, 1400);
    } catch {
      showEscrowAddressCopyFailed(copyBtnEl);
    }
  });
}

function selectDonateRail(panel: Element, name: "onchain" | "lightning"): void {
  panel.querySelectorAll<HTMLButtonElement>(".donate-rail").forEach((rail) => {
    const on = rail.dataset.tab === name;
    rail.classList.toggle("active", on);
    rail.setAttribute("aria-selected", on ? "true" : "false");
  });
  panel.querySelectorAll<HTMLElement>(".donate-pane").forEach((pane) => {
    pane.hidden = pane.dataset.pane !== name;
  });
}

function bindDonateRails(panel: Element): void {
  panel.querySelectorAll<HTMLButtonElement>(".donate-rail").forEach((rail) => {
    rail.addEventListener("click", () => {
      const name = rail.dataset.tab === "lightning" ? "lightning" : "onchain";
      selectDonateRail(panel, name);
    });
  });
  if (/(?:^|[?&])(?:rail=lightning|donate=ln)(?:&|$)/.test(location.search)) {
    selectDonateRail(panel, "lightning");
  }
}

function setLightningUnavailable(panel: Element, reason: string): void {
  const ready = panel.querySelector<HTMLElement>("#donate-ln-ready");
  const unavail = panel.querySelector<HTMLElement>("#donate-ln-unavailable");
  const wait = panel.querySelector<HTMLElement>("#donate-ln-wait");
  if (ready) ready.hidden = true;
  if (unavail) unavail.hidden = false;
  if (wait) wait.textContent = reason;
  panel
    .querySelector<HTMLButtonElement>("#donate-rail-lightning")
    ?.classList.add("donate-rail-limited");
}

function setLightningReady(panel: Element): void {
  const ready = panel.querySelector<HTMLElement>("#donate-ln-ready");
  const unavail = panel.querySelector<HTMLElement>("#donate-ln-unavailable");
  if (ready) ready.hidden = false;
  if (unavail) unavail.hidden = true;
  panel
    .querySelector<HTMLButtonElement>("#donate-rail-lightning")
    ?.classList.remove("donate-rail-limited");
}

function setDonateStatusEl(
  el: HTMLElement | null,
  message: string | null,
  kind?: "ok" | "bad" | "live" | "warn",
): void {
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("ok", "bad", "live", "warn");
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.classList.toggle("ok", kind === "ok");
  el.classList.toggle("bad", kind === "bad");
  el.classList.toggle("live", kind === "live");
  el.classList.toggle("warn", kind === "warn");
}

function setDonateCreditStatus(panel: Element, message: string | null, kind?: "ok" | "bad" | "live" | "warn"): void {
  setDonateStatusEl(panel.querySelector<HTMLElement>("#donate-credit-status"), message, kind);
}

/**
 * Donate modal: record/claim did not link a deposit the watcher saw (any
 * refusal, 5xx or offline). It claims neither ownership ("your gift") nor
 * that the deposit is in escrow before it confirms. Copy: UI UX + Review.
 */
export const DONATE_LINK_REFUSED_COPY =
  "A new deposit was seen at this address, but this page couldn't link it to your account. If you sent it, it will be held in escrow once it confirms.";

export const DONATE_LINK_REFUSED_DIRECT_COPY =
  "A new deposit was seen at this address, but this page couldn't link it to your account. If you sent it, it is already with the builder.";

function setDonateConfirmStatus(panel: Element, message: string | null, kind?: "ok" | "bad" | "live"): void {
  setDonateStatusEl(panel.querySelector<HTMLElement>("#donate-confirm-status"), message, kind);
}

/**
 * The amount field a donor types into first: the on-chain or Lightning
 * amount of the rail on screen, or null while the pay step is hidden.
 */
export function visibleDonateAmountInput(root: Element): HTMLInputElement | null {
  const inputs = root.querySelectorAll<HTMLInputElement>("#donate-amount, #donate-ln-amount");
  for (const el of Array.from(inputs)) {
    if (isRenderedIn(el, root)) return el;
  }
  return null;
}

/**
 * True when the donor is already on a control inside the Donate modal (other
 * than Close, and still on screen), so a re-render must not move focus.
 */
function donorIsUsingDonateModal(modal: Element): boolean {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    modal.contains(active) &&
    active.id !== "donate-close" &&
    isRenderedIn(active, modal)
  );
}

/** Initial focus in the Donate modal: the amount field when it's on screen, else Close. */
export function focusDonateEntry(modal: Element): void {
  const target =
    visibleDonateAmountInput(modal) ||
    modal.querySelector<HTMLButtonElement>("#donate-close");
  target?.focus();
}

function setDonateStep(panel: Element, step: "credit" | "pay"): void {
  panel.setAttribute("data-donate-step", step);
  panel.querySelectorAll<HTMLElement>(".donate-step").forEach((el) => {
    el.hidden = el.dataset.donateStep !== step;
  });
  // Arriving on the pay step: start in the amount field, unless the donor is
  // already using another control (the claim check re-binds on reopen).
  const modal = panel.closest(".site-modal");
  if (step === "pay" && modal && !modal.hasAttribute("hidden") && !donorIsUsingDonateModal(modal)) {
    visibleDonateAmountInput(panel)?.focus();
  }
  const dialog = panel.closest<HTMLElement>("[aria-labelledby]");
  if (dialog) {
    dialog.setAttribute(
      "aria-labelledby",
      step === "credit" ? "donate-modal-title" : "donate-pay-title",
    );
  }
}

function syncCreditSummary(panel: Element, prefs: CreditPreferences): void {
  const summary = panel.querySelector<HTMLElement>("#donate-credit-summary");
  if (!summary) return;
  summary.hidden = false;
  summary.textContent = creditSummaryText(prefs);
}

function activeCreditPreferences(panel: Element): CreditPreferences {
  const fromFields = panel.querySelector("#donate-credit-public")
    ? readCreditPreferences(panel, "donate-credit")
    : null;
  return fromFields || loadStoredCreditPreferences() || {
    public_credit: true,
    anonymous: false,
    show_amount: false,
  };
}

async function resolveInitialDonateStep(
  opts: DonateBindOpts,
): Promise<{ step: "credit" | "pay"; prefs: CreditPreferences | null }> {
  if (opts.creditPrefs) {
    const prefs = syncStoredCreditPreferencesFromProfile(opts.creditPrefs);
    if (prefs) return { step: "pay", prefs };
  }

  const stored = loadStoredCreditPreferences();
  if (stored) return { step: "pay", prefs: stored };

  if (opts.signedIn && opts.proposalId && WORKERS_API) {
    try {
      const res = await authFetch(
        `${WORKERS_API.replace(/\/$/, "")}/contributions/mine/${encodeURIComponent(opts.proposalId)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as {
          contributions?: Array<{
            public_credit: boolean;
            anonymous: boolean;
            show_amount: boolean;
          }>;
        };
        const first = data.contributions?.[0];
        if (first) {
          const prefs: CreditPreferences = {
            public_credit: first.public_credit && !first.anonymous,
            anonymous: first.anonymous || !first.public_credit,
            show_amount: Boolean(first.show_amount),
          };
          saveStoredCreditPreferences(prefs);
          return { step: "pay", prefs };
        }
      }
    } catch {
      /* fall through to credit step */
    }
  }

  return { step: "credit", prefs: null };
}

/** Wire credit step + pay step navigation; polls mempool on pay for confirmations. */
function bindDonateWizard(panel: Element, opts: DonateBindOpts): void {
  bindCreditPreferenceGates(panel, "donate-credit");
  if (opts.onAuthed) bindLoginHandlers(opts.onAuthed);

  const claimWrap = panel.querySelector<HTMLElement>("#donate-credit-claim");
  let utxoStop: (() => void) | null = null;
  let balanceStop: (() => void) | null = null;
  // The gift whose result this panel's status line shows (txid:vout). Runs
  // themselves live in gift-link.ts, outside the modal and the view.
  let shownGift: string | null = null;

  const stopWatchers = () => {
    utxoStop?.();
    balanceStop?.();
    utxoStop = null;
    balanceStop = null;
  };
  (panel as HTMLElement & { __stopDonateWatchers?: () => void }).__stopDonateWatchers =
    stopWatchers;

  const setWatchHintVisible = (visible: boolean) => {
    const hint = panel.querySelector<HTMLElement>("#donate-watch-hint");
    if (hint) hint.hidden = !visible;
  };

  /** This panel is on screen (not in a closed or removed modal). */
  const panelShowing = () => {
    if (!panel.isConnected) return false;
    const modal = panel.closest<HTMLElement>("#donate-modal");
    return !modal || !modal.hidden;
  };

  let hintHiddenForOutage = false;
  let watchUnavailable = false;
  const setWatchUnavailable = (unavailable: boolean) => {
    watchUnavailable = unavailable;
    const line = panel.querySelector<HTMLElement>("#donate-watch-unavailable");
    if (line) line.hidden = !unavailable;
    const hint = panel.querySelector<HTMLElement>("#donate-watch-hint");
    if (unavailable) {
      // "Detected automatically" is not true while the read is failing.
      if (hint && !hint.hidden) {
        hint.hidden = true;
        hintHiddenForOutage = true;
      }
    } else if (hintHiddenForOutage) {
      hintHiddenForOutage = false;
      if (hint) hint.hidden = false;
    }
  };

  const linkOutpoint = async (utxo: {
    txid: string;
    vout: number;
    value: number;
  }) => {
    if (!opts.proposalId || !opts.signedIn) return;
    const key = giftKey(utxo.txid, utxo.vout);
    shownGift = key;
    const mine = () => shownGift === key;
    setWatchHintVisible(false);
    setDonateConfirmStatus(panel, "Linking funder credit…", "live");
    setDonateCreditStatus(panel, null);
    try {
      const prefs = activeCreditPreferences(panel);
      // App-level run (gift-link.ts): transient record failures retry for a
      // bounded window; 4xx and 409 stay final. Closing the modal or
      // navigating doesn't stop it; unload and a session change do. Each
      // gift's result lands on its own toast, and here only while this
      // panel still shows that gift.
      const linked = await linkGift({
        proposalTitle: opts.proposalTitle || opts.proposalId,
        record: {
          proposal_id: opts.proposalId,
          txid: utxo.txid,
          vout: utxo.vout,
          address: opts.address,
          anonymous: prefs.anonymous || !prefs.public_credit,
          public_credit: prefs.public_credit && !prefs.anonymous,
          legal_name: readLegalName(panel),
          proposal_path: opts.proposalPath,
          proposal_title: opts.proposalTitle,
        },
        claim:
          opts.mode !== "endowment"
            ? {
                proposal_id: opts.proposalId,
                txid: utxo.txid,
                vout: utxo.vout,
                legal_name: readLegalName(panel),
                proposal_path: opts.proposalPath,
                proposal_title: opts.proposalTitle,
                ...prefs,
              }
            : null,
        valueSats: utxo.value,
        finalPayment: Boolean(opts.direct),
        onRetry: () => {
          if (mine()) setDonateConfirmStatus(panel, RECORD_RETRY_STATUS_COPY, "live");
        },
        // Modal open and showing this gift: inline line only, no toast.
        inlineShown: () => mine() && panelShowing(),
      }).catch((e: unknown) => {
        if (!mine()) return null; // a newer gift owns this line; its toast has the result
        throw e;
      });
      if (!mine() || linked === null) return;
      if (linked === "pending") {
        // workers#91 202: no row yet. Neutral line, no Link button, no retry.
        setDonateConfirmStatus(panel, RECORD_PENDING_INDEX_COPY);
        return;
      }
      if (linked === "session_changed") {
        // Sign-out or another account mid-link: neutral line, no Link button.
        setDonateConfirmStatus(
          panel,
          opts.direct ? GIFT_SESSION_CHANGED_DIRECT_COPY : GIFT_SESSION_CHANGED_COPY,
        );
        return;
      }
      if (!linked) {
        // Stopped (page unload): no failure line, no Link button.
        setDonateConfirmStatus(panel, null);
        return;
      }
      setDonateConfirmStatus(
        panel,
        `Credit linked for ${formatSats(utxo.value)}. Receipt appears in Account after confirmation.`,
        "ok",
      );
      if (claimWrap) claimWrap.hidden = true;
      opts.onCreditLinked?.();
    } catch {
      // Never surface raw server text here ("already claimed by another
      // user", etc.): it can name another donor's state. Same line for
      // refusals, 5xx and network errors.
      setDonateConfirmStatus(
        panel,
        opts.direct ? DONATE_LINK_REFUSED_DIRECT_COPY : DONATE_LINK_REFUSED_COPY,
        "bad",
      );
      showClaimable([utxo]);
    }
  };

  const showAnonymousReceipt = (utxo: {
    txid: string;
    vout: number;
    value: number;
  }) => {
    if (opts.proposalId) {
      // One attempt (no retries signed out); only the 202 outcome is shown.
      void recordContributionWithRetry(
        {
          proposal_id: opts.proposalId,
          txid: utxo.txid,
          vout: utxo.vout,
          address: opts.address,
          anonymous: true,
          public_credit: false,
        },
        { delaysMs: [] },
      )
        .then((outcome) => {
          if (outcome !== "pending_index") return;
          setDonateConfirmStatus(panel, RECORD_PENDING_INDEX_COPY);
          // Modal closed when the 202 lands: the same line as a neutral toast.
          if (!panelShowing()) {
            showGiftToast(
              giftKey(utxo.txid, utxo.vout),
              opts.proposalTitle || opts.proposalId || "this proposal",
              "pending",
            );
          }
        })
        .catch(() => undefined);
    }
    if (!claimWrap) return;
    const outpoint = `${utxo.txid}:${utxo.vout}`;
    try {
      sessionStorage.setItem(
        `plebly:donate-receipt:${opts.address}`,
        JSON.stringify({
          rail: "onchain",
          txid: utxo.txid,
          vout: utxo.vout,
          value: utxo.value,
          at: Date.now(),
        }),
      );
    } catch {
      /* ignore */
    }
    claimWrap.hidden = false;
    claimWrap.innerHTML = `<p class="donate-credit-seen">${
      opts.direct
        ? "Save this receipt. It identifies this payment."
        : "Save this receipt. Refunds need this outpoint and a signed proof of the payment."
    }</p>
      <ul class="donate-credit-utxos"><li>
        <span class="mono" title="${escapeHtml(outpoint)}">${escapeHtml(utxo.txid.slice(0, 12))}…:${utxo.vout}</span>
        <span>${escapeHtml(formatSats(utxo.value))}</span>
        <button type="button" class="btn" data-copy-receipt="${escapeHtml(outpoint)}">Copy receipt</button>
      </li></ul>`;
    claimWrap
      .querySelector<HTMLButtonElement>("[data-copy-receipt]")
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget as HTMLButtonElement;
        const value = btn.dataset.copyReceipt || "";
        if (!value) return;
        try {
          await navigator.clipboard.writeText(value);
          const prev = btn.textContent;
          btn.textContent = "Copied";
          setTimeout(() => {
            btn.textContent = prev;
          }, 1400);
        } catch {
          /* ignore */
        }
      });
    setDonateConfirmStatus(
      panel,
      `Payment seen · receipt ${utxo.txid.slice(0, 12)}…:${utxo.vout}`,
      "ok",
    );
  };

  const showClaimable = (utxos: { txid: string; vout: number; value: number }[]) => {
    if (!claimWrap || !utxos.length || !opts.proposalId) return;
    if (!opts.signedIn) {
      showAnonymousReceipt(utxos[0]!);
      return;
    }
    // Don't offer manual linking on shared addresses.
    if (opts.escrowShared !== false) {
      claimWrap.hidden = true;
      claimWrap.innerHTML = "";
      return;
    }
    claimWrap.hidden = false;
    claimWrap.innerHTML = `<p class="donate-credit-seen">Couldn’t auto-link — pick your payment:</p>
      <ul class="donate-credit-utxos">${utxos
        .map(
          (u) => `<li>
            <span class="mono">${escapeHtml(u.txid.slice(0, 12))}…:${u.vout}</span>
            <span>${escapeHtml(formatSats(u.value))}</span>
            <button type="button" class="btn" data-claim-txid="${escapeHtml(u.txid)}" data-claim-vout="${u.vout}" data-claim-value="${u.value}">Link this</button>
          </li>`,
        )
        .join("")}</ul>`;
    claimWrap.querySelectorAll<HTMLButtonElement>("[data-claim-txid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const txid = btn.dataset.claimTxid || "";
        const vout = Number(btn.dataset.claimVout);
        const value = Number(btn.dataset.claimValue);
        if (!txid || !Number.isFinite(vout)) return;
        void linkOutpoint({ txid, vout, value: Number.isFinite(value) ? value : 0 });
      });
    });
  };

  const startBalanceWatch = () => {
    if (balanceStop) return;
    const watchAddress = balanceAddressFor({
      escrow_address: opts.address,
      escrow_shared: opts.escrowShared,
    });
    if (!watchAddress) return;
    const watcher = watchConfirmedBalance(
      watchAddress,
      (balance, { previous }) => {
        if (previous == null) {
          // First known balance (the page's read failed or timed out): show
          // it, but there is no delta to announce and nothing has confirmed.
          opts.onBalanceUpdate?.(balance);
          return;
        }
        setWatchHintVisible(false);
        const statusEl = panel.querySelector<HTMLElement>("#donate-confirm-status");
        const alreadyLinked =
          statusEl?.textContent?.toLowerCase().includes("credit linked") ?? false;
        if (!alreadyLinked) {
          setDonateConfirmStatus(
            panel,
            donateBalanceStatus(balance, previous, Boolean(opts.direct)),
            "ok",
          );
        }
        opts.onBalanceUpdate?.(balance);
      },
      {
        baseline:
          typeof opts.initialBalance === "number" && Number.isFinite(opts.initialBalance)
            ? opts.initialBalance
            : undefined,
        intervalMs: opts.balancePollMs ?? 10_000,
      },
    );
    balanceStop = watcher.stop;
  };

  const startUtxoWatch = () => {
    if (utxoStop) return;
    const watcher = watchNewUtxos(
      opts.address,
      (utxos) => {
        if (!utxos.length) return;
        setWatchHintVisible(false);
        if (utxos.some((u) => !u.status?.confirmed)) {
          setDonateConfirmStatus(panel, "Payment seen · confirming…", "live");
        }
        const pick =
          utxos.find((u) => u.status?.confirmed) || utxos[0];
        if (!pick) return;
        if (opts.signedIn && opts.proposalId) {
          void linkOutpoint(pick);
          return;
        }
        showAnonymousReceipt(pick);
      },
      {
        intervalMs: opts.utxoPollMs ?? 8000,
        onBaselineState: (state) => setWatchUnavailable(state === "unavailable"),
      },
    );
    utxoStop = watcher.stop;
  };

  const restoreStoredReceipt = () => {
    try {
      const raw = sessionStorage.getItem(
        `plebly:donate-receipt:${opts.address}`,
      );
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        rail?: string;
        txid?: string;
        vout?: number;
        value?: number;
        swap_id?: string;
      };
      if (
        parsed.rail === "onchain" &&
        parsed.txid &&
        typeof parsed.vout === "number"
      ) {
        showAnonymousReceipt({
          txid: parsed.txid,
          vout: parsed.vout,
          value: Number(parsed.value) || 0,
        });
      }
    } catch {
      /* ignore */
    }
  };

  const goPay = (prefs: CreditPreferences) => {
    saveStoredCreditPreferences(prefs);
    if (opts.signedIn) {
      applyCreditPreferencesToFields(panel, prefs, "donate-credit");
      syncCreditSummary(panel, prefs);
    }
    setDonateStep(panel, "pay");
    setDonateCreditStatus(panel, null);
    setDonateConfirmStatus(panel, null);
    // Edit -> Continue during an outage: the can't-check line is still up, so
    // "detected automatically" stays hidden until a good read.
    if (watchUnavailable) {
      setWatchHintVisible(false);
      hintHiddenForOutage = true;
    } else {
      setWatchHintVisible(true);
    }
    if (claimWrap) {
      claimWrap.hidden = true;
      claimWrap.innerHTML = "";
    }
    if (!opts.signedIn) restoreStoredReceipt();
    if (!opts.direct) {
      startBalanceWatch();
      startUtxoWatch();
    }
  };

  panel.querySelector<HTMLButtonElement>("#donate-link-submit")?.addEventListener(
    "click",
    () => {
      const txid = (
        panel.querySelector<HTMLInputElement>("#donate-link-txid")?.value || ""
      )
        .trim()
        .toLowerCase();
      const vout = Math.floor(
        Number(panel.querySelector<HTMLInputElement>("#donate-link-vout")?.value),
      );
      if (!/^[0-9a-f]{64}$/.test(txid)) {
        setDonateConfirmStatus(panel, "Enter the transaction id.", "bad");
        return;
      }
      if (!Number.isInteger(vout) || vout < 0) {
        setDonateConfirmStatus(panel, "Enter the output index.", "bad");
        return;
      }
      const utxo = { txid, vout, value: 0 };
      if (opts.signedIn && opts.proposalId) void linkOutpoint(utxo);
      else showAnonymousReceipt(utxo);
    },
  );

  panel.querySelector<HTMLButtonElement>("#donate-credit-continue")?.addEventListener(
    "click",
    () => {
      const prefs = opts.signedIn
        ? readCreditPreferences(panel, "donate-credit")
        : {
            public_credit: false,
            anonymous: true,
            show_amount: false,
          };
      goPay(prefs);
    },
  );

  panel.querySelector<HTMLButtonElement>("#donate-credit-edit")?.addEventListener(
    "click",
    () => {
      const stored = loadStoredCreditPreferences();
      if (stored) applyCreditPreferencesToFields(panel, stored, "donate-credit");
      setDonateStep(panel, "credit");
    },
  );

  panel.querySelectorAll<HTMLButtonElement>(".donate-credit-signin").forEach((btn) => {
    btn.addEventListener("click", () => {
      setDonateStep(panel, "credit");
      panel
        .querySelector<HTMLElement>("#donate-step-credit .login-choices a, #donate-step-credit .login-choices button")
        ?.focus();
    });
  });

  void resolveInitialDonateStep(opts).then(({ step, prefs }) => {
    if (prefs) {
      applyCreditPreferencesToFields(panel, prefs, "donate-credit");
      syncCreditSummary(panel, prefs);
    }
    if (step === "pay" && (prefs || hasStoredCreditPreferences())) {
      goPay(prefs || loadStoredCreditPreferences()!);
    } else {
      setDonateStep(panel, "credit");
    }
  });
}

/**
 * Lightning settled but the credit isn't linked yet: 5xx (incl. workers#90's 503 for a swap not
 * indexed yet, claim busy, swap lookup failed) or no response. Retry is offered.
 */
export const LIGHTNING_LINK_FAILED_COPY =
  "Your Lightning payment went through. Your funder credit isn't showing yet. Try again in a few minutes.";

/** Lightning settled but the server refused the link (4xx, or a 2xx without ok): no Retry. */
export const LIGHTNING_LINK_REFUSED_COPY =
  "Your Lightning payment went through, but we couldn't link it to your account.";

function setLightningRetry(panel: Element, onRetry: (() => void) | null): void {
  panel.querySelector("#donate-ln-credit-retry")?.remove();
  if (!onRetry) return;
  const status = panel.querySelector<HTMLElement>("#donate-credit-status");
  if (!status) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "donate-ln-credit-retry";
  btn.className = "btn ghost";
  btn.textContent = "Retry";
  btn.addEventListener("click", onRetry, { once: true });
  status.insertAdjacentElement("afterend", btn);
}

/** Exported for tests. */
export async function linkLightningCredit(
  panel: Element,
  opts: DonateBindOpts,
  swapId: string,
): Promise<void> {
  if (!opts.signedIn || !opts.proposalId) return;
  setLightningRetry(panel, null);
  setDonateCreditStatus(panel, "Linking Lightning funder credit…", "live");
  try {
    await claimContributionWithRetry({
      proposal_id: opts.proposalId,
      swap_id: swapId,
      ...activeCreditPreferences(panel),
    });
    setDonateCreditStatus(panel, "Lightning credit linked.", "ok");
    opts.onCreditLinked?.();
  } catch (e) {
    // Never show server text here. The payment already settled, so this is a
    // warning, not an error (no red). Only "try later" failures (5xx, no
    // response) offer Retry; a refusal (4xx) won't change by retrying.
    if (claimFailureIsRetryable(e)) {
      setDonateCreditStatus(panel, LIGHTNING_LINK_FAILED_COPY, "warn");
      setLightningRetry(panel, () => void linkLightningCredit(panel, opts, swapId));
    } else {
      setDonateCreditStatus(panel, LIGHTNING_LINK_REFUSED_COPY, "warn");
    }
  }
}

function bindLightningDonate(
  panel: Element,
  opts: DonateBindOpts,
  status: LightningStatus,
): void {
  setLightningReady(panel);

  const amountInput = panel.querySelector<HTMLInputElement>("#donate-ln-amount");
  const feeEl = panel.querySelector<HTMLElement>("#donate-ln-fee");
  const createBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-create");
  const invoiceWrap = panel.querySelector<HTMLElement>("#donate-ln-invoice");
  const qrImg = panel.querySelector<HTMLImageElement>("#donate-ln-qr");
  const bolt11El = panel.querySelector<HTMLElement>("#donate-ln-bolt11");
  const copyBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-copy");
  const weblnBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-webln");
  const statusEl = panel.querySelector<HTMLElement>("#donate-ln-status");
  const errorEl = panel.querySelector<HTMLElement>("#donate-ln-error");
  const receiptEl = panel.querySelector<HTMLElement>("#donate-ln-receipt");
  const swapIdEl = panel.querySelector<HTMLElement>("#donate-ln-swap-id");
  const copySwapBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-copy-swap");
  const amountEcho = panel.querySelector<HTMLElement>("#donate-ln-amount-echo");
  const newBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-new");
  const readyEl = panel.querySelector<HTMLElement>("#donate-ln-ready");
  let settledLinked = false;
  let waitingInvoice = false;

  const setLnPhase = (phase: "compose" | "wait" | "done") => {
    waitingInvoice = phase === "wait";
    if (readyEl) readyEl.dataset.lnPhase = phase;
  };

  const showSwapReceipt = (swapId: string) => {
    try {
      sessionStorage.setItem(
        `plebly:donate-receipt:${opts.address}`,
        JSON.stringify({ rail: "lightning", swap_id: swapId, at: Date.now() }),
      );
    } catch {
      /* ignore */
    }
    if (swapIdEl) swapIdEl.textContent = swapId;
    if (receiptEl) receiptEl.hidden = false;
  };

  const { min, max } = lightningLimits(status);
  const guestProject = opts.mode !== "endowment" && !opts.signedIn;
  const loginEl = panel.querySelector<HTMLElement>("#donate-ln-login");
  const limitsEl = panel.querySelector<HTMLElement>("#donate-ln-limits");
  if (loginEl) loginEl.hidden = !guestProject;
  if (createBtn && guestProject) {
    createBtn.disabled = true;
    createBtn.textContent = "Sign in to invoice";
  }
  // #donate-ln-signin carries .donate-credit-signin, so bindDonateWizard already
  // wires it to the credit step. A second listener here relayed a click to
  // #donate-credit-signin and ran that handler twice.
  if (amountInput) {
    amountInput.min = String(min);
    amountInput.max = String(max);
    amountInput.placeholder = `${min}+`;
  }
  if (limitsEl) {
    limitsEl.hidden = false;
    limitsEl.textContent = `${formatSats(min)}–${formatSats(max)} per invoice.`;
  }

  // Drop presets outside processor limits
  panel.querySelectorAll<HTMLButtonElement>('.donate-preset[data-rail="ln"]').forEach((btn) => {
    const sats = Number(btn.dataset.sats);
    if (Number.isFinite(sats) && (sats < min || sats > max)) btn.hidden = true;
  });

  const updateFeeHint = () => {
    if (!feeEl || !amountInput) return;
    const n = Math.floor(Number(amountInput.value));
    if (!Number.isFinite(n) || n <= 0) {
      feeEl.hidden = true;
      return;
    }
    feeEl.hidden = false;
    feeEl.textContent = lightningFeeHint({
      status,
      mode: opts.mode === "endowment" ? "endowment" : "project",
    });
  };

  amountInput?.addEventListener("input", updateFeeHint);

  panel.querySelectorAll<HTMLButtonElement>('.donate-preset[data-rail="ln"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.sats ?? "";
      panel
        .querySelectorAll('.donate-preset[data-rail="ln"]')
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (amountInput && raw) amountInput.value = raw;
      updateFeeHint();
    });
  });

  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  const stopPoll = () => {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const setError = (msg: string | null) => {
    if (!errorEl) return;
    if (!msg) {
      errorEl.hidden = true;
      errorEl.textContent = "";
      return;
    }
    errorEl.hidden = false;
    errorEl.textContent = msg;
  };

  const renderSwap = async (swap: LightningSwapView) => {
    if (invoiceWrap) invoiceWrap.hidden = false;
    if (bolt11El) {
      bolt11El.textContent = swap.bolt11;
      bolt11El.title = swap.bolt11;
    }
    if (amountEcho && swap.invoice_amount_sats > 0) {
      amountEcho.hidden = false;
      amountEcho.textContent = `Invoice for ${formatSats(swap.invoice_amount_sats)}.`;
    }
    if (qrImg) {
      try {
        const bolt11 = swap.bolt11.trim();
        const uri = /^lightning:/i.test(bolt11)
          ? bolt11
          : `lightning:${bolt11}`;
        qrImg.src = await QRCode.toDataURL(uri.toUpperCase(), {
          width: 168,
          margin: 1,
          errorCorrectionLevel: "L",
          color: themeQrColors(),
        });
      } catch {
        /* ignore */
      }
    }
    if (weblnBtn) {
      weblnBtn.hidden = !(
        window as Window & { webln?: unknown }
      ).webln;
    }
    if (feeEl) {
      feeEl.hidden = false;
      feeEl.textContent = lightningFeeHint({
        status,
        mode: opts.mode === "endowment" ? "endowment" : "project",
        expectedOnchainSats: swap.expected_onchain_sats,
      });
    }
    if (swap.swap_id) showSwapReceipt(swap.swap_id);
    if (statusEl) {
      const sentence = lightningStatusSentence(swap.status, {
        error: swap.error,
        endowment: opts.mode === "endowment",
      });
      statusEl.textContent = sentence.text;
      statusEl.classList.toggle("live", sentence.kind === "live");
      statusEl.classList.toggle("ok", sentence.kind === "ok");
      statusEl.classList.toggle("bad", sentence.kind === "bad");
    }
    if (["failed", "expired"].includes(swap.status)) {
      setLnPhase("compose");
      if (newBtn) newBtn.hidden = false;
    } else if (swap.status === "settled") {
      setLnPhase("done");
      if (newBtn) newBtn.hidden = true;
    } else {
      setLnPhase("wait");
      if (newBtn) newBtn.hidden = true;
    }
  };

  const startPoll = (swapId: string, immediate = false) => {
    stopPoll();
    settledLinked = false;
    let delayMs = 8_000;
    const tick = async () => {
      if (document.hidden) {
        pollTimer = setTimeout(() => void tick(), delayMs);
        return;
      }
      try {
        const swap = await fetchLightningSwap(swapId);
        await renderSwap(swap);
        if (swap.status === "settled" && !settledLinked) {
          settledLinked = true;
          stopPoll();
          if (opts.mode !== "endowment") {
            void linkLightningCredit(panel, opts, swapId);
          }
          return;
        }
        if (["failed", "expired"].includes(swap.status)) {
          stopPoll();
          return;
        }
        delayMs = Math.min(delayMs + 4_000, 20_000);
      } catch {
        /* keep polling */
      }
      pollTimer = setTimeout(() => void tick(), delayMs);
    };
    pollTimer = setTimeout(() => void tick(), immediate ? 0 : delayMs);
  };

  const resetCompose = () => {
    stopPoll();
    waitingInvoice = false;
    setLnPhase("compose");
    if (invoiceWrap) invoiceWrap.hidden = true;
    if (newBtn) newBtn.hidden = true;
    if (statusEl) {
      statusEl.textContent = "";
      statusEl.classList.remove("live", "ok", "bad");
    }
    if (createBtn && !guestProject) {
      createBtn.disabled = false;
      createBtn.textContent = "Create Lightning invoice";
    }
  };

  createBtn?.addEventListener("click", async () => {
    if (waitingInvoice) return;
    setError(null);
    stopPoll();
    if (guestProject) {
      setError("Sign in to create a Lightning invoice.");
      return;
    }
    const amount = Math.floor(Number(amountInput?.value));
    const amountErr = lightningAmountError(amount, status);
    if (amountErr) {
      setError(amountErr);
      if (amountInput) amountInput.setAttribute("aria-invalid", "true");
      return;
    }
    amountInput?.removeAttribute("aria-invalid");
    if (createBtn) {
      createBtn.disabled = true;
      createBtn.textContent = "Creating…";
    }
    try {
      const swap =
        opts.mode === "endowment"
          ? await createEndowmentLightningInvoice({
              amount_sats: amount,
              escrow_address: opts.address,
              anonymous: activeCreditPreferences(panel).anonymous,
              legal_name: readLegalName(panel),
            })
          : await createLightningInvoice({
              proposal_id: opts.proposalId,
              proposal_path: opts.proposalPath,
              escrow_address: opts.address,
              amount_sats: amount,
              legal_name: readLegalName(panel),
              proposal_title: opts.proposalTitle,
            });
      await renderSwap(swap);
      startPoll(swap.swap_id);
    } catch (e) {
      setError((e as Error).message);
      resetCompose();
    } finally {
      if (createBtn && !waitingInvoice) {
        createBtn.disabled = false;
        createBtn.textContent = "Create Lightning invoice";
      }
    }
  });

  newBtn?.addEventListener("click", () => {
    setError(null);
    resetCompose();
  });

  copyBtn?.addEventListener("click", async () => {
    const text = bolt11El?.textContent?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1400);
    } catch {
      /* ignore */
    }
  });

  copySwapBtn?.addEventListener("click", async () => {
    const text = swapIdEl?.textContent?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const prev = copySwapBtn.textContent;
      copySwapBtn.textContent = "Copied";
      setTimeout(() => {
        copySwapBtn.textContent = prev;
      }, 1400);
    } catch {
      /* ignore */
    }
  });

  weblnBtn?.addEventListener("click", async () => {
    const bolt11 = bolt11El?.textContent?.trim();
    if (!bolt11) return;
    setError(null);
    try {
      await weblnPay(bolt11);
      if (statusEl) {
        statusEl.textContent = "Payment sent. Waiting for confirmation.";
        statusEl.classList.add("live");
        statusEl.classList.remove("ok", "bad");
      }
    } catch (e) {
      setError((e as Error).message || "WebLN payment failed");
    }
  });

  try {
    const raw = sessionStorage.getItem(`plebly:donate-receipt:${opts.address}`);
    if (raw) {
      const parsed = JSON.parse(raw) as { rail?: string; swap_id?: string };
      if (parsed.rail === "lightning" && parsed.swap_id) {
        void fetchLightningSwap(parsed.swap_id)
          .then(async (swap) => {
            await renderSwap(swap);
            if (!["failed", "expired", "settled"].includes(swap.status)) {
              startPoll(swap.swap_id);
            }
          })
          .catch(() => {
            showSwapReceipt(parsed.swap_id!);
          });
      }
    }
  } catch {
    /* ignore */
  }
}

/** Pay the listing's Lightning Address. No OpenNode charge and no swap poll. */
function bindCreatorLightning(
  panel: Element,
  opts: DonateBindOpts,
  address: string,
): void {
  setLightningReady(panel);
  const amountInput = panel.querySelector<HTMLInputElement>("#donate-ln-amount");
  const createBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-create");
  const invoiceWrap = panel.querySelector<HTMLElement>("#donate-ln-invoice");
  const qrImg = panel.querySelector<HTMLImageElement>("#donate-ln-qr");
  const bolt11El = panel.querySelector<HTMLElement>("#donate-ln-bolt11");
  const copyBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-copy");
  const weblnBtn = panel.querySelector<HTMLButtonElement>("#donate-ln-webln");
  const amountEcho = panel.querySelector<HTMLElement>("#donate-ln-amount-echo");
  const statusEl = panel.querySelector<HTMLElement>("#donate-ln-status");
  const errorEl = panel.querySelector<HTMLElement>("#donate-ln-error");
  const feeEl = panel.querySelector<HTMLElement>("#donate-ln-fee");
  const loginEl = panel.querySelector<HTMLElement>("#donate-ln-login");
  const guest = !opts.signedIn;
  if (loginEl) loginEl.hidden = !guest;
  if (feeEl) {
    feeEl.hidden = false;
    feeEl.textContent = "Real bitcoin, sent straight to the builder's Lightning Address. The payment is final.";
  }
  if (createBtn && guest) {
    createBtn.disabled = true;
    createBtn.textContent = "Sign in to invoice";
  }
  // Re-binds (every Donate open calls bindDonatePanel) must not stack listeners.
  if (panel.hasAttribute("data-creator-ln-bound")) {
    void address;
    return;
  }
  panel.setAttribute("data-creator-ln-bound", "1");
  panel.querySelectorAll<HTMLButtonElement>('.donate-preset[data-rail="ln"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.sats ?? "";
      panel
        .querySelectorAll('.donate-preset[data-rail="ln"]')
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (amountInput && raw) amountInput.value = raw;
    });
  });
  const setError = (msg: string | null) => {
    if (!errorEl) return;
    errorEl.hidden = !msg;
    errorEl.textContent = msg || "";
  };
  createBtn?.addEventListener("click", async () => {
    if (guest || !opts.proposalId) {
      setError("Sign in to create a Lightning invoice.");
      return;
    }
    const amount = Math.floor(Number(amountInput?.value));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter an amount in sats.");
      return;
    }
    setError(null);
    if (createBtn) createBtn.disabled = true;
    try {
      const invoice = await createCreatorLightningInvoice({
        proposal_id: opts.proposalId,
        amount_sats: amount,
      });
      panel.querySelectorAll(".donate-ln-check").forEach((el) => el.remove());
      if (invoiceWrap) invoiceWrap.hidden = false;
      if (bolt11El) {
        bolt11El.textContent = invoice.bolt11;
        bolt11El.title = invoice.bolt11;
      }
      if (amountEcho && invoice.invoice_amount_sats > 0) {
        amountEcho.hidden = false;
        amountEcho.textContent = `Invoice for ${formatSats(invoice.invoice_amount_sats)}.`;
      }
      if (weblnBtn) {
        weblnBtn.hidden = !(window as Window & { webln?: unknown }).webln;
      }
      if (qrImg) {
        try {
          const uri = `lightning:${invoice.bolt11.trim()}`;
          qrImg.src = await QRCode.toDataURL(uri.toUpperCase(), {
            width: 168,
            margin: 1,
            errorCorrectionLevel: "L",
            color: themeQrColors(),
          });
        } catch {
          qrImg.removeAttribute("src");
        }
      }
      if (statusEl) {
        statusEl.textContent = invoice.hold_id
          ? "Pay this invoice from your wallet. After it settles, check the payment."
          : "Pay this invoice from your wallet. This service does not report the payment, so it will not be listed here.";
      }
      if (invoice.hold_id && statusEl) {
        panel.querySelectorAll(".donate-ln-check").forEach((el) => el.remove());
        const check = document.createElement("button");
        check.type = "button";
        check.className = "btn donate-ln-check";
        check.textContent = "I paid — check";
        check.addEventListener("click", async () => {
          check.disabled = true;
          let confirmed = false;
          try {
            const prefs = activeCreditPreferences(panel);
            const result = await confirmCreatorLightning(invoice.hold_id || "", {
              anonymous: prefs.anonymous || !prefs.public_credit,
            });
            confirmed = Boolean(result.paid);
            statusEl.textContent = confirmed
              ? "Payment confirmed."
              : "Not confirmed yet. Pay the invoice, then check again.";
            if (confirmed) check.remove();
          } catch (e) {
            statusEl.textContent = (e as Error).message;
          } finally {
            if (!confirmed) check.disabled = false;
          }
        });
        statusEl.after(check);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (createBtn) createBtn.disabled = false;
    }
  });
  copyBtn?.addEventListener("click", async () => {
    const text = bolt11El?.textContent?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1400);
    } catch {
      /* ignore */
    }
  });
  weblnBtn?.addEventListener("click", async () => {
    const bolt11 = bolt11El?.textContent?.trim();
    if (!bolt11) return;
    setError(null);
    try {
      await weblnPay(bolt11);
      if (statusEl) {
        statusEl.textContent = "Payment sent. Check the payment to confirm.";
      }
    } catch (e) {
      setError((e as Error).message || "WebLN payment failed");
    }
  });
  void address;
}

export async function bindDonatePanel(
  root: ParentNode,
  opts: DonateBindOpts | string,
): Promise<void> {
  const panel = root.querySelector("#donate");
  if (!panel) return;

  const normalized: DonateBindOpts =
    typeof opts === "string"
      ? { address: opts, proposalId: null, proposalPath: "" }
      : opts;
  const endowment = normalized.mode === "endowment";

  // Wire rails + wizard before any network so Donate opens immediately for guests.
  bindDonateRails(panel);
  bindDonateWizard(panel, normalized);
  void bindOnchainDonate(panel, normalized.address);

  const creatorLn =
    panel.querySelector<HTMLElement>("[data-creator-ln]")?.dataset.creatorLn?.trim() ||
    "";
  if (creatorLn) {
    bindCreatorLightning(panel, normalized, creatorLn);
    return;
  }

  if (!endowment && !normalized.proposalPath) {
    setLightningUnavailable(
      panel,
      "Lightning needs a listed project.",
    );
    return;
  }

  if (!lightningUiAllowed()) {
    setLightningUnavailable(
      panel,
      !onchainPaymentsEnabled()
        ? "This listing has no Lightning Address."
        : "Lightning invoices are unavailable right now. Try again in a few minutes.",
    );
    return;
  }

  const status = await fetchLightningStatus();
  if (!status.enabled) {
    setLightningUnavailable(
      panel,
      status.reason ||
        "Lightning invoices are unavailable right now. Try again in a few minutes.",
    );
    return;
  }
  bindLightningDonate(panel, normalized, status);
}

/** Survives vitest resetModules so rebinds can remove the prior listener. */
const DONATE_CLICK_HANDLER_KEY = "__pleblyDonateClickHandler";

/** Latest proposal/page opts so a Donate click can mount chrome before open. */
export type DonateChromeContext = {
  root: ParentNode;
  proposal: Proposal;
  panelOpts: DonateBindOpts;
  /** In-flight /claims that may supply escrow when markdown omitted it. */
  claimStatusPromise?: Promise<{
    escrow_address?: string | null;
    state?: string | null;
    status?: string | null;
  } | null> | null;
  /** True when ?donate query param was present — open modal after claim check. */
  wantsDonateOpen?: boolean;
  /** True when ?rail=lightning query param was present. */
  wantsLnRail?: boolean;
  /**
   * Catalog status (read before the claim view merged in) is closed to funds
   * (plebly.fund#74): never mount or open the Donate modal, whatever the
   * claim view says.
   */
  fundsClosed?: boolean;
  /**
   * isCatalogEscrowHidden(catalog row) read at page load. When true, Donate never
   * opens or mounts, whatever the claim view later says.
   */
  catalogEscrowHidden?: boolean;
};

let donateChromeContext: DonateChromeContext | null = null;

export function setDonateChromeContext(
  ctx: DonateChromeContext | null,
): void {
  donateChromeContext = ctx;
}

export function getDonateChromeContext(): DonateChromeContext | null {
  return donateChromeContext;
}

/** Latest QR render per Donate panel, so an older (slower) render never wins. */
const donateQrSeq = new WeakMap<Element, number>();
const donateQrPending = new WeakMap<Element, Promise<void>>();

function donatePanelIn(root: ParentNode): Element | null {
  if (root instanceof Element && root.id === "donate") return root;
  return root.querySelector("#donate");
}

/** Amount (sats) currently typed in the on-chain pane, or null. */
function donateAmountSats(panel: Element): number | null {
  const raw = panel.querySelector<HTMLInputElement>("#donate-amount")?.value ?? "";
  const n = Number(raw);
  return raw !== "" && Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

export const DONATE_QR_LOADING = "Loading QR…";
export const DONATE_QR_FAILED = "QR unavailable. Copy the address instead.";

/** Fixed-size box shown in place of the QR image; `null` removes it. */
function setDonateQrPlaceholder(qrImg: HTMLImageElement, text: string | null): void {
  const wrap = qrImg.parentElement;
  if (!wrap) return;
  let ph = wrap.querySelector<HTMLElement>("[data-qr-placeholder]");
  if (text == null) {
    ph?.remove();
    return;
  }
  if (!ph) {
    ph = document.createElement("span");
    ph.className = "donate-qr-placeholder";
    ph.setAttribute("data-qr-placeholder", "");
    ph.setAttribute("role", "status");
    wrap.insertBefore(ph, qrImg);
  }
  ph.textContent = text;
}

/**
 * Wallet link + QR for the panel's current address and amount. Both use the
 * exact address (never the chunked display). No address → both hidden and
 * cleared, never a stale value.
 */
function renderDonatePaymentTargets(panel: Element): Promise<void> {
  const addr = panel.getAttribute("data-donate-address") || "";
  const wallet = panel.querySelector<HTMLAnchorElement>("#donate-wallet");
  const qrImg = panel.querySelector<HTMLImageElement>("#donate-qr");
  const seq = (donateQrSeq.get(panel) ?? 0) + 1;
  donateQrSeq.set(panel, seq);
  if (!addr) {
    if (wallet) {
      wallet.removeAttribute("href");
      wallet.hidden = true;
    }
    if (qrImg) {
      qrImg.removeAttribute("src");
      qrImg.removeAttribute("data-qr-uri");
      qrImg.removeAttribute("data-qr-address");
      qrImg.hidden = true;
      setDonateQrPlaceholder(qrImg, null);
    }
    const done = Promise.resolve();
    donateQrPending.set(panel, done);
    return done;
  }
  const uri = bitcoinUri(addr, donateAmountSats(panel));
  if (wallet) {
    wallet.href = uri;
    wallet.hidden = false;
  }
  if (!qrImg) return Promise.resolve();
  // A different address must never keep showing the old code while the new
  // one renders.
  if (qrImg.getAttribute("data-qr-address") !== addr) {
    qrImg.removeAttribute("src");
    qrImg.removeAttribute("data-qr-uri");
    qrImg.removeAttribute("data-qr-address");
  }
  // No image yet: a fixed-size "Loading QR…" box instead of an empty/broken
  // <img>, so nothing jumps. Same-address re-renders (amount) keep the old
  // image until the new one lands.
  if (qrImg.hasAttribute("src")) {
    qrImg.hidden = false;
  } else {
    qrImg.hidden = true;
    setDonateQrPlaceholder(qrImg, DONATE_QR_LOADING);
  }
  const done = (async () => {
    try {
      const src = await QRCode.toDataURL(uri, {
        width: 168,
        margin: 1,
        color: themeQrColors(),
      });
      if (donateQrSeq.get(panel) !== seq) return;
      qrImg.src = src;
      qrImg.setAttribute("data-qr-uri", uri);
      qrImg.setAttribute("data-qr-address", addr);
      qrImg.hidden = false;
      setDonateQrPlaceholder(qrImg, null);
    } catch {
      if (donateQrSeq.get(panel) === seq && !qrImg.hasAttribute("src")) {
        setDonateQrPlaceholder(qrImg, DONATE_QR_FAILED);
      }
    }
  })();
  donateQrPending.set(panel, done);
  return done;
}

/**
 * The one place the Donate modal's address changes: displayed address, copy
 * target, QR, wallet (BIP21) link and explorer link move together. An empty
 * or wrong-network address hides and clears all of them.
 */
export function syncDonateModalEscrow(
  address: string,
  scope: ParentNode = document,
): void {
  const addr = String(address || "").trim();
  if (!addr || !escrowAddressMatchesNetwork(addr)) return clearDonateModalAddress(scope);
  const root =
    scope instanceof Document || scope instanceof Element ? scope : document;
  const code = root.querySelector<HTMLElement>("#donate-address");
  if (code) renderEscrowAddressInto(code, addr);
  const copy = root.querySelector<HTMLElement>("#donate-copy");
  if (copy) copy.setAttribute("data-copy", addr);
  setDonateAddressTargetsHidden(root, false);
  const panel = donatePanelIn(root);
  if (panel) {
    // "Copied." belonged to the previous address.
    if (panel.getAttribute("data-donate-address") !== addr) hideDonateCopiedLine(panel);
    panel.setAttribute("data-donate-address", addr);
    void renderDonatePaymentTargets(panel);
  }
  // Class lookups stay inside the Donate panel: the bond / fee pay panel on
  // the same page uses .donate-explorer-link too (fee-pay.ts).
  const explorer = donateExplorerLink(root);
  if (explorer) {
    explorer.href = `${MEMPOOL_WEB}/address/${encodeURIComponent(addr)}`;
  }
}

/** The Donate modal's own explorer link (never the bond / fee panel's). */
function donateExplorerLink(root: ParentNode): HTMLAnchorElement | null {
  return donatePanelIn(root)?.querySelector<HTMLAnchorElement>(".donate-explorer-link") ?? null;
}

/** #84's "Copied. / Couldn't copy." line: stale once the address changes or pauses. */
function hideDonateCopiedLine(panel: Element): void {
  panel.querySelectorAll<HTMLElement>(".escrow-addr-copied").forEach((el) => {
    el.hidden = true;
    el.classList.remove("is-error");
  });
}

// Defined once in donate-closed-note.ts (shared with the closed note / next card).
export { DONATE_PAUSED_LINE };

/** On-chain controls that only make sense with a payable address. */
const DONATE_PAUSED_HIDES = [
  ".donate-pane-onchain .donate-qr-wrap",
  'label[for="donate-amount"]',
  ".donate-pane-onchain .donate-amount-row",
  ".donate-pane-onchain .donate-presets",
  "#donate-escrow-label",
  "#donate-escrow-contrast",
  "#donate-watch-hint",
  ".donate-pane-onchain .escrow-addr-note", // #84's signet-only line, when present
];

/**
 * hidden=true: no valid address. Address, Copy and explorer are hidden, the
 * paused line takes the address's spot, and the amount box, presets, QR box
 * and "send any amount here" lines are hidden. hidden=false undoes exactly
 * that (only what this function hid comes back).
 */
function setDonateAddressTargetsHidden(root: ParentNode, hidden: boolean): void {
  // Everything here is looked up inside the Donate panel only (never
  // page-wide: other panels share these class names).
  const box = donatePanelIn(root);
  if (!box) return;
  for (const sel of ["#donate-address", "#donate-copy", ".donate-explorer-link"]) {
    const el = box.querySelector<HTMLElement>(sel);
    if (el) el.hidden = hidden;
  }
  const code = box.querySelector<HTMLElement>("#donate-address");
  let paused = box.querySelector<HTMLElement>("#donate-paused");
  if (hidden) {
    hideDonateCopiedLine(box);
    for (const sel of DONATE_PAUSED_HIDES) {
      box.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        if (el.hidden) return;
        el.hidden = true;
        el.setAttribute("data-paused-hidden", "");
      });
    }
    if (!paused && code?.parentElement) {
      paused = document.createElement("p");
      paused.id = "donate-paused";
      paused.className = "donate-paused";
      paused.setAttribute("role", "status");
      code.parentElement.insertBefore(paused, code);
    }
    if (paused) paused.textContent = DONATE_PAUSED_LINE;
  } else {
    box.querySelectorAll<HTMLElement>("[data-paused-hidden]").forEach((el) => {
      el.hidden = false;
      el.removeAttribute("data-paused-hidden");
    });
    paused?.remove();
  }
}

/** No valid address: clear and hide address, copy, QR, wallet and explorer. */
function clearDonateModalAddress(scope: ParentNode): void {
  const root =
    scope instanceof Document || scope instanceof Element ? scope : document;
  const code = root.querySelector<HTMLElement>("#donate-address");
  if (code) {
    code.textContent = "";
    code.removeAttribute("title");
  }
  root.querySelector<HTMLElement>("#donate-copy")?.removeAttribute("data-copy");
  donateExplorerLink(root)?.removeAttribute("href");
  setDonateAddressTargetsHidden(root, true);
  const panel = donatePanelIn(root);
  if (panel) {
    panel.removeAttribute("data-donate-address");
    void renderDonatePaymentTargets(panel);
  }
}

function findDonateModal(root: ParentNode): HTMLElement | null {
  return (
    (root instanceof Document || root instanceof Element
      ? root.querySelector<HTMLElement>("#donate-modal")
      : null) || document.querySelector<HTMLElement>("#donate-modal")
  );
}

/** The endowment page's own Donate modal (its address comes only from /endowment). */
function isEndowmentDonateModal(modal: Element | null | undefined): boolean {
  return modal?.getAttribute("data-donate-scope") === "endowment";
}

/** A project's Donate modal (never the endowment's). */
function findProjectDonateModal(): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>("#donate-modal")].find(
      (m) => !isEndowmentDonateModal(m),
    ) || null
  );
}

/** Which project a Donate modal belongs to (checked on a project change). */
function donateModalOwnerAttrs(p: Proposal): string {
  const id = String(p.id || "").trim();
  const path = String(p.path || "").trim();
  return `${id ? ` data-donate-proposal-id="${escapeHtml(id)}"` : ""}${
    path ? ` data-donate-proposal-path="${escapeHtml(path)}"` : ""
  }`;
}

type ProjectKeys = { id?: string | null; path?: string | null };

function idFromPath(path: string): string {
  return (path.split("/").pop() || "").replace(/\.md$/i, "");
}

/** Same project: same repo path, or the same id (from the id or the path's file name). */
function sameDonateProject(a: ProjectKeys, b: ProjectKeys): boolean {
  const ap = String(a.path || "").trim();
  const bp = String(b.path || "").trim();
  if (ap && bp && ap === bp) return true;
  const ids = (k: ProjectKeys) =>
    [String(k.id || "").trim(), idFromPath(String(k.path || "").trim())]
      .filter(Boolean)
      .map((x) => x.toLowerCase());
  const bIds = new Set(ids(b));
  return ids(a).some((x) => bIds.has(x));
}

/** The modal is tagged for project `p` (untagged or the endowment's: no). */
function donateModalIsTaggedFor(modal: HTMLElement, p: ProjectKeys): boolean {
  const own = { id: modal.dataset.donateProposalId, path: modal.dataset.donateProposalPath };
  if (isEndowmentDonateModal(modal) || (!own.id && !own.path)) return false;
  return sameDonateProject(own, p);
}

function donateModalIsFor(modal: HTMLElement, path: string): boolean {
  return sameDonateProject(
    { id: modal.dataset.donateProposalId, path: modal.dataset.donateProposalPath },
    { path },
  );
}

/** The modal is tagged for a different project than `p` (untagged: not foreign). */
function donateModalIsForeign(modal: HTMLElement, p: ProjectKeys): boolean {
  // The endowment's modal belongs to no project.
  if (isEndowmentDonateModal(modal)) return true;
  const own = { id: modal.dataset.donateProposalId, path: modal.dataset.donateProposalPath };
  if (!own.id && !own.path) return false;
  return !sameDonateProject(own, p);
}

/** The project page being shown, set when a project page starts rendering. */
let activeDonateProject: { path: string; ids: string[] } | null = null;

/**
 * A project page starts rendering: another project's Donate modal is closed
 * (see closeDonateModalOnProposalChange), and every async claim/escrow result
 * started for another project is dropped from now on.
 */
export function beginDonateProject(path: string): void {
  closeDonateModalOnProposalChange(path);
  activeDonateProject = { path, ids: [] };
}

/**
 * A page that isn't a project page renders (main.ts render): no project is
 * active and the Donate context is cleared, so no claim/escrow result for the
 * previous project applies any more. The previous project's Donate modal gets
 * the normal close: watchers stopped, a running link shows its Linking toast.
 * The endowment page's own modal is left alone.
 */
export function endDonateProject(): void {
  activeDonateProject = null;
  setDonateChromeContext(null);
  for (const modal of [...document.querySelectorAll<HTMLElement>("#donate-modal")]) {
    if (!isEndowmentDonateModal(modal)) closeForeignDonateModal(modal);
  }
}

/** The page's proposal loaded: remember its id too (its path may differ from the route's). */
export function noteDonateProject(path: string, p: ProjectKeys): void {
  if (!activeDonateProject || activeDonateProject.path !== path) return;
  const id = String(p.id || "").trim();
  if (id) activeDonateProject.ids.push(id);
  const pp = String(p.path || "").trim();
  if (pp) activeDonateProject.ids.push(idFromPath(pp));
}

/**
 * An async claim/escrow result started for project `p` may still touch the
 * Donate context or modal: only while `p` is the project on screen (the
 * route, and the project page being rendered). Otherwise it is dropped.
 */
export function donateResultIsCurrent(p: ProjectKeys): boolean {
  const loc = proposalKeysFromLocation();
  if ((loc.path || loc.id) && !sameDonateProject(p, loc)) return false;
  const active = activeDonateProject;
  // No project page is active (home, listing, endowment, account, …): nothing is current.
  if (!active) return false;
  const own = sameDonateProject(p, { path: active.path });
  const byId = active.ids.some((id) => sameDonateProject(p, { id }));
  return own || byId;
}

/**
 * Moving to another project: a Donate modal (open or not) that belongs to a
 * different project is closed and unmounted, with its panel's address
 * watchers stopped, so the new project never inherits the old project's
 * panel, address or watchers. Same close as the Close button: a gift still
 * linking keeps running and shows its "Linking…" toast at once.
 */
export function closeDonateModalOnProposalChange(nextPath: string): void {
  const modal = findDonateModal(document);
  if (!modal || donateModalIsFor(modal, nextPath)) return;
  closeForeignDonateModal(modal);
}

function closeForeignDonateModal(modal: HTMLElement): void {
  for (const panel of modal.querySelectorAll<HTMLElement & { __stopDonateWatchers?: () => void }>(
    ".donate-panel",
  )) {
    panel.__stopDonateWatchers?.();
  }
  const wasOpen = !modal.hidden;
  modal.hidden = true;
  if (wasOpen) document.body.classList.remove("modal-open");
  modal.remove();
  surfaceGiftLinks();
}

/**
 * Close and unmount the donate modal when claim-view resolves blocked.
 * Clears the escrow address display so the user sees no address during blocked state.
 */
export function closeDonateModalWhenBlocked(): void {
  // A project's claim view decides this; it never closes the endowment's modal.
  const modal = findProjectDonateModal();
  if (!modal) return;

  // Clear escrow address, copy target, QR and wallet link so nothing stale remains.
  clearDonateModalAddress(modal);

  // Close the modal
  modal.hidden = true;
  document.body.classList.remove("modal-open");

  // Remove the modal from DOM entirely
  modal.remove();
  // A gift still linking now shows its toast at once (no silent gap).
  surfaceGiftLinks();
}

function donateReceiveAddress(
  ctx: {
    proposal?: Parameters<typeof proposalReceiveAddress>[0];
    panelOpts?: { address?: string; direct?: boolean };
  } | null
  | undefined,
): string {
  if (!ctx) return "";
  const direct =
    Boolean(ctx.proposal && listingPaysBuilder(ctx.proposal)) ||
    Boolean(ctx.panelOpts?.direct);
  const verified = proposalReceiveAddress(
    direct && ctx.proposal
      ? { ...ctx.proposal, funding_route: "direct-builder" }
      : ctx.proposal,
  );
  if (direct) return verified;
  return (verified || String(ctx.panelOpts?.address || "")).trim();
}

function currentDonateEscrowAddress(): string {
  return donateReceiveAddress(donateChromeContext);
}

/** /p/{id} or /proposal/... → claim fetch keys when chrome context is missing. */
function proposalKeysFromLocation(): { path: string; id: string | null } {
  const pathName = String(location.pathname || "");
  const stable = pathName.match(/\/p\/([^/]+)\/?$/i);
  if (stable) {
    const raw = decodeURIComponent(stable[1]).replace(/\.md$/i, "");
    return { path: "", id: raw };
  }
  const nested = pathName.match(/\/proposal\/(.+?)\/?$/i);
  if (nested) {
    let slug = decodeURIComponent(nested[1]).replace(/\.md$/i, "");
    if (!slug.startsWith("proposals/")) slug = `proposals/${slug}`;
    const id = slug.split("/").pop() || null;
    return { path: `${slug}.md`, id };
  }
  return { path: "", id: null };
}

/**
 * Append HTML that contains #donate-modal, then drop any prior host.
 * Never remove the existing node first — a failed parse must leave a popup.
 */
function replaceDonateModalHtml(html: string, opts?: { reveal?: boolean }): HTMLElement | null {
  const prev = findDonateModal(document);
  const wasOpen = prev ? !prev.hidden : Boolean(opts?.reveal);
  const wrap = document.createElement("div");
  wrap.innerHTML = html.trim();
  const next =
    wrap.querySelector<HTMLElement>("#donate-modal") ||
    (wrap.firstElementChild as HTMLElement | null);
  if (!next) return prev;
  document.body.appendChild(next);
  if (prev && prev !== next) prev.remove();
  if (wasOpen || opts?.reveal) next.hidden = false;
  return next;
}

function donateShellHtml(): string {
  // Claim-view-first: shell NEVER includes escrow address; shows "Checking…" until claim allows.
  return `<div class="site-modal donate-modal" id="donate-modal" data-donate-shell="1">
    <div class="site-modal-backdrop" data-close-donate tabindex="-1" aria-hidden="true"></div>
    <div class="site-modal-card donate-modal-card" role="dialog" aria-modal="true" aria-labelledby="donate-pay-title">
      <button type="button" class="site-modal-close" id="donate-close" aria-label="Close">${solidIcon("xmark")}</button>
      <div class="donate-panel" id="donate" data-donate-step="pay">
        <section class="donate-step" data-donate-step="pay" id="donate-step-pay">
          <div class="donate-panel-head">
            <h2 class="donate-title" id="donate-pay-title">Donate</h2>
            <p class="muted" id="donate-escrow-pending">Checking…</p>
          </div>
        </section>
      </div>
    </div>
  </div>`;
}

/**
 * Sync body host for Donate clicks — NEVER includes escrow address initially.
 * Claim-view-first: full chrome is filled by ensureDonateModalMounted only after
 * the claim check allows. The shell shows "Checking…" until then.
 */
function insertDonateModalShell(): HTMLElement {
  const existing = findDonateModal(document);
  if (existing) {
    // Do NOT sync escrow address here — wait for claim check
    return existing;
  }
  // Claim-view-first: insert shell with NO escrow address
  const modal = replaceDonateModalHtml(donateShellHtml(), { reveal: true });
  if (modal) {
    const owner = donateChromeContext?.proposal;
    if (owner?.id) modal.dataset.donateProposalId = owner.id;
    if (owner?.path) modal.dataset.donateProposalPath = owner.path;
    return modal;
  }
  const fallback = document.createElement("div");
  fallback.id = "donate-modal";
  fallback.className = "site-modal donate-modal";
  fallback.setAttribute("data-donate-shell", "1");
  document.body.appendChild(fallback);
  return fallback;
}

/** Capture-phase Donate open — call from main so SPA route churn cannot miss it. */
export function installDonateClickCapture(): void {
  bindDonateModal(document);
}

/**
 * Mount #donate-modal if missing, waiting on claim-status escrow when needed.
 * Claim-view-first: ALWAYS runs the blocked check before injecting any escrow address.
 * Null claim = blocked → close, unmount, return null.
 */
export async function ensureDonateModalMounted(
  root: ParentNode = document,
): Promise<HTMLElement | null> {
  // Voided/settled catalog row: never mount or fill the modal.
  if (donateChromeContext?.catalogEscrowHidden) {
    closeDonateModalWhenBlocked();
    return null;
  }

  let modal = findDonateModal(root);

  // Claim-view-first: do NOT early return when modal already shows address.
  // Always run the blocked check to ensure voided proposals don't leak escrow.

  let ctx = donateChromeContext;
  const locKeys = proposalKeysFromLocation();

  if (ctx?.fundsClosed) {
    closeDonateModalWhenBlocked();
    return null;
  }

  const applyClaimEscrow = (
    target: DonateChromeContext,
    status: {
      escrow_address?: string | null;
      funding_route?: string | null;
      pay_to_address?: string | null;
      pay_to_verified?: boolean | null;
      state?: string | null;
      status?: string | null;
    } | null,
  ) => {
    const receive = proposalReceiveAddress(status);
    if (!receive) return;
    const direct = listingPaysBuilder(status);
    const nextStatus =
      status?.state === "claimed" ||
      status?.state === "in_review" ||
      status?.state === "completed"
        ? status.state
        : status?.status || target.proposal.status;
    if (direct) {
      target.proposal.funding_route = "direct-builder";
      target.proposal.pay_to_address = receive;
      target.proposal.pay_to_verified = true;
      target.panelOpts.direct = true;
    } else {
      target.proposal.escrow_address = receive;
    }
    if (nextStatus) target.proposal.status = nextStatus;
    target.panelOpts.address = receive;
  };

  if (!ctx) {
    const path = locKeys.path;
    const id = locKeys.id;
    if (!path && !id) {
      // No context and no location keys — treat as blocked
      closeDonateModalWhenBlocked();
      return null;
    }
    const status = await fetchClaimStatus(path, id).catch(() => null);
    // Claim-view-first: null claim = blocked
    if (!status) {
      closeDonateModalWhenBlocked();
      return null;
    }
    // Claim-view-first: blocked claim closes modal
    if (isDonateBlocked(null, status)) {
      closeDonateModalWhenBlocked();
      return null;
    }
    const addr0 = proposalReceiveAddress(status);
    if (!addr0) {
      closeDonateModalWhenBlocked();
      return null;
    }
    if (!escrowAddressMatchesNetwork(addr0)) {
      closeDonateModalWhenBlocked();
      return null;
    }
    const directListing = listingPaysBuilder(status);
    const synthetic: DonateChromeContext = {
      root: document,
      proposal: {
        id: status.proposal_id || id || "",
        path: status.proposal_path || path || "",
        title: status.title || "Project",
        status: status.state || status.status || "listed",
        funding_route: directListing ? "direct-builder" : null,
        pay_to_address: directListing ? addr0 : null,
        pay_to_verified: directListing ? true : null,
        escrow_address: directListing ? null : addr0,
      } as Proposal,
      panelOpts: {
        address: addr0,
        direct: directListing,
        proposalId: status.proposal_id || id,
        proposalPath: status.proposal_path || path,
        proposalTitle: status.title || "Project",
        signedIn: false,
      },
      // Save resolved claim status so subsequent calls don't re-fetch
      claimStatusPromise: Promise.resolve(status),
    };
    setDonateChromeContext(synthetic);
    ctx = synthetic;
  }

  type ResolvedClaimStatus = {
    escrow_address?: string | null;
    funding_route?: string | null;
    pay_to_address?: string | null;
    pay_to_verified?: boolean | null;
    state?: string | null;
    status?: string | null;
    psbt?: { structured_state?: string } | null;
    accepting_funds?: boolean | null;
  } | null;
  // A result for a project no longer on screen never touches the modal.
  const ctxProject = { id: ctx.proposal.id, path: ctx.proposal.path };
  const stale = () => !donateResultIsCurrent(ctxProject);
  if (stale()) return null;

  let resolvedClaimStatus: ResolvedClaimStatus = null;
  if (ctx.claimStatusPromise) {
    const awaited = await ctx.claimStatusPromise.catch(() => null);
    if (stale()) return null;
    resolvedClaimStatus = awaited as ResolvedClaimStatus;
    applyClaimEscrow(ctx, resolvedClaimStatus);
  }

  let addr = donateReceiveAddress(ctx);

  // Click-path fallback: in-flight promise missing/stale — fetch by proposal id.
  if (!addr) {
    const path =
      String(ctx.proposal.path || ctx.panelOpts.proposalPath || locKeys.path || "").trim();
    const id = ctx.proposal.id || ctx.panelOpts.proposalId || locKeys.id || null;
    if (path || id) {
      resolvedClaimStatus = await fetchClaimStatus(path, id).catch(() => null);
      if (stale()) return null;
      // Claim-view-first: null claim = blocked
      if (!resolvedClaimStatus) {
        closeDonateModalWhenBlocked();
        return null;
      }
      applyClaimEscrow(
        ctx,
        resolvedClaimStatus,
      );
      // Save resolved claim status so subsequent calls don't re-fetch
      setDonateChromeContext({
        ...ctx,
        claimStatusPromise: Promise.resolve(resolvedClaimStatus),
      });
      addr = donateReceiveAddress(ctx);
    }
  }

  // Claim-view-first: ALWAYS run blocked check before returning or injecting address
  if (isDonateBlocked(ctx.proposal, resolvedClaimStatus)) {
    closeDonateModalWhenBlocked();
    return null;
  }

  if (!addr || !escrowAddressMatchesNetwork(addr)) {
    closeDonateModalWhenBlocked();
    return null;
  }

  await mountDonateChromeWhenEscrowKnown(
    ctx.root,
    ctx.proposal,
    {
      ...ctx.panelOpts,
      address: addr,
    },
    { ignoreStatusGate: true },
  );
  if (stale()) return null;
  modal = findDonateModal(document) || modal;
  // Never write into a modal tagged for another project.
  if (modal && donateModalIsForeign(modal, ctxProject)) return null;
  if (modal) syncDonateModalEscrow(addr, modal);
  return modal;
}

export function bindDonateModal(
  root: ParentNode,
  opts?: { open?: boolean; rail?: "onchain" | "lightning" },
): void {
  const openBtns = [
    ...root.querySelectorAll<HTMLButtonElement>(
      "[data-open-donate], #donate-open",
    ),
  ];
  let lastOpener: HTMLButtonElement | null = openBtns[0] || null;

  // Prefer document delegation so SPA re-renders / late mount never miss clicks.
  const bindRoot: Document | Element =
    root instanceof Document ? root : document;

  const reveal = (modal: HTMLElement, ev?: Event) => {
    const from =
      ev?.target instanceof Element
        ? ev.target.closest<HTMLButtonElement>(
            "[data-open-donate], #donate-open",
          )
        : null;
    if (from) lastOpener = from;
    else if (ev?.currentTarget instanceof HTMLButtonElement) {
      lastOpener = ev.currentTarget;
    }
    // The stored address goes only into the modal tagged for that project,
    // and only while that project's page is the one on screen.
    const ctx = donateChromeContext;
    const addr = currentDonateEscrowAddress();
    if (addr && ctx && donateModalIsTaggedFor(modal, ctx.proposal) && donateResultIsCurrent(ctx.proposal)) {
      syncDonateModalEscrow(addr, modal);
    }
    modal.hidden = false;
    document.body.classList.add("modal-open");
    const panel = modal.querySelector("#donate");
    if (opts?.rail === "lightning" && panel) {
      selectDonateRail(panel, "lightning");
    }
    // reveal() runs again once the claim check mounts the panel; don't pull
    // focus off a field the donor is already in.
    if (!donorIsUsingDonateModal(modal)) focusDonateEntry(modal);
    window.addEventListener("keydown", onEscape);
  };

  // Claim-view-first: insert shell with NO escrow and "Checking…" note.
  // Address is only injected after ensureDonateModalMounted confirms claim allows.
  const open = (ev?: Event) => {
    // Voided/settled catalog row: a stray Donate button opens nothing.
    if (donateChromeContext?.catalogEscrowHidden) return;
    let modal: HTMLElement | null = null;
    try {
      // Claim-view-first: never include address in initial shell
      modal = insertDonateModalShell();
      reveal(modal, ev);
    } catch {
      modal = insertDonateModalShell();
      try {
        reveal(modal, ev);
      } catch {
        /* Stub is on the body even if focus/reveal throws. */
      }
    }
    void (async () => {
      try {
        const ensured = await ensureDonateModalMounted(bindRoot);
        // ensured === null means claim-view resolved blocked — modal already closed
        if (ensured === null) {
          return;
        }
        const host = ensured || findDonateModal(document);
        if (!host) {
          // Claim check failed or modal removed — do not reveal
          return;
        }
        // Only sync address AFTER claim check passes. reveal() writes it only
        // into the modal tagged for that project, while its page is on screen.
        const addr = currentDonateEscrowAddress();
        reveal(host, ev);
        if (donateChromeContext) {
          await bindDonatePanel(host, {
            ...donateChromeContext.panelOpts,
            address: addr,
          });
        }
      } catch {
        // Claim check failed — close modal, do not reveal address
        closeDonateModalWhenBlocked();
      }
    })();
  };

  const close = () => {
    const modal = findDonateModal(bindRoot);
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    window.removeEventListener("keydown", onEscape);
    lastOpener?.focus();
    // A gift still linking now shows its toast at once (no silent gap).
    surfaceGiftLinks();
  };

  const onEscape = (e: KeyboardEvent) => {
    const modal = findDonateModal(bindRoot);
    if (e.key === "Escape" && modal && !modal.hidden) close();
  };

  const onDelegateClick = (ev: Event) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;
    if (t.closest("#donate-close, [data-close-donate]")) {
      close();
      return;
    }
    const btn = t.closest<HTMLButtonElement>(
      "[data-open-donate], #donate-open",
    );
    if (!btn) return;
    open(ev);
  };
  // Replace prior handler (document property survives vitest resetModules).
  const rootObj = bindRoot as Document & Record<string, unknown>;
  const prev = rootObj[DONATE_CLICK_HANDLER_KEY];
  if (typeof prev === "function") {
    bindRoot.removeEventListener(
      "click",
      prev as EventListener,
      true,
    );
    bindRoot.removeEventListener(
      "click",
      prev as EventListener,
      false,
    );
  }
  rootObj[DONATE_CLICK_HANDLER_KEY] = onDelegateClick;
  // Capture so stopPropagation on bubble never blocks Donate open.
  bindRoot.addEventListener("click", onDelegateClick, true);

  if (opts?.open) open();
}

/**
 * When markdown lacked escrow at first paint, claim status may supply
 * escrow_address. Insert #donate-modal on document.body (survives
 * .proposal-page re-renders) and bind. No-op when modal already exists
 * or address invalid. Status gate skipped when ignoreStatusGate (Donate click).
 * 
 * Claim-view-first: when claimStatus is provided and indicates blocked,
 * closes any open modal and returns false.
 */
export async function mountDonateChromeWhenEscrowKnown(
  root: ParentNode,
  proposal: Proposal,
  panelOpts: DonateBindOpts,
  opts?: { ignoreStatusGate?: boolean; claimStatus?: ClaimViewForDonate },
): Promise<boolean> {
  const directListing =
    listingPaysBuilder(proposal) || Boolean(panelOpts.direct);
  if (directListing) panelOpts.direct = true;
  // A direct address has to come from the verified proposal. The options
  // address is only the escrow fallback.
  const addr = donateReceiveAddress({ proposal, panelOpts });
  if (!addr || !escrowAddressMatchesNetwork(addr)) return false;
  // Started for a project that is no longer on screen: touch nothing.
  if (!donateResultIsCurrent(proposal)) return false;

  // Catalog status closed to funds (plebly.fund#74): never mount.
  if (donateChromeContext?.fundsClosed) {
    closeDonateModalWhenBlocked();
    return false;
  }

  // Catalog-level blocking — also close any open modal
  if (isCatalogDonateBlocked(proposal)) {
    closeDonateModalWhenBlocked();
    return false;
  }

  // Claim-view-first: when claim status provided and indicates blocked, close modal
  if (opts?.claimStatus !== undefined) {
    if (!isClaimViewDonateAllowed(opts.claimStatus)) {
      closeDonateModalWhenBlocked();
      return false;
    }
  }

  if (
    !opts?.ignoreStatusGate &&
    !isDonateChromeStatus(String(proposal.status || ""))
  ) {
    return false;
  }

  setDonateChromeContext({
    root,
    proposal,
    panelOpts,
    claimStatusPromise: donateChromeContext?.claimStatusPromise,
    wantsDonateOpen: donateChromeContext?.wantsDonateOpen,
    wantsLnRail: donateChromeContext?.wantsLnRail,
    fundsClosed: donateChromeContext?.fundsClosed,
  });

  let existing = findDonateModal(root);
  // Never reuse or write into a modal tagged for another project: close it
  // (watchers stopped, a running link surfaces) and mount this project's own.
  if (existing && donateModalIsForeign(existing, proposal)) {
    closeForeignDonateModal(existing);
    existing = null;
  }
  if (existing && !existing.hasAttribute("data-donate-shell")) {
    // Prefer body host: move out of .proposal-page if a prior path nested it.
    if (existing.parentElement !== document.body) {
      document.body.appendChild(existing);
    }
    syncDonateModalEscrow(addr, existing);
    bindDonateModal(document);
    return false;
  }

  const html = donateModalHtml(
    directListing
      ? {
          ...proposal,
          funding_route: "direct-builder" as const,
          pay_to_verified: true as const,
          pay_to_address: proposal.pay_to_address || addr,
        }
      : { ...proposal, escrow_address: addr },
    { signedIn: Boolean(panelOpts.signedIn) },
  );
  if (!html) {
    if (existing) {
      syncDonateModalEscrow(addr, existing);
      bindDonateModal(document);
      return true;
    }
    return false;
  }

  const mounted = replaceDonateModalHtml(html, {
    reveal: Boolean(existing && !existing.hidden),
  });
  if (!mounted) {
    if (existing) syncDonateModalEscrow(addr, existing);
    return Boolean(existing);
  }

  bindDonateModal(document);
  try {
    await bindDonatePanel(document, {
      ...panelOpts,
      address: addr,
      direct: directListing || panelOpts.direct,
    });
  } catch {
    /* Reveal/address sync must not depend on panel bind (LN status, etc.). */
  }
  // After the await: only this project's own modal, and only while it's on screen.
  if (mounted.isConnected && donateResultIsCurrent(proposal)) syncDonateModalEscrow(addr, mounted);
  return true;
}

/** Escrow address row for on-chain panel (injected after claim view confirms). */
export function onChainEscrowRowHtml(
  escrowAddress: string,
  label = "Escrow address",
  copiedLine?: string,
): string {
  const addr = String(escrowAddress || "").trim();
  if (!addr) return "";
  // Chunked for reading (CSS margin only, no inserted characters); Copy uses
  // the exact address. Only rendered where the address row already was.
  return `<div class="onchain-row" id="onchain-escrow-row" data-escrow-address-block>
    <span class="onchain-label">${escapeHtml(label)}</span>
    <div class="onchain-value">
      <code class="mono escrow-addr" id="onchain-escrow-address" title="${escapeHtml(addr)}">${escrowAddressChunksHtml(addr)}</code>
      <span class="onchain-actions">
        ${explorerLink(`${MEMPOOL_WEB}/address/${encodeURIComponent(addr)}`, "Explorer")}
        <button type="button" class="copy-btn" data-escrow-copy="${escapeHtml(addr)}" title="Copy address">Copy</button>
      </span>
      ${escrowAddressSignetNoteHtml()}
      ${escrowAddressCopiedHtml(copiedLine)}
    </div>
  </div>`;
}

export function onChainPanelHtml(
  p: Proposal,
  opts?: { hideEscrow?: boolean },
): string {
  const rows: string[] = [];

  // Declined, voided, refunding, …: never show the escrow address.
  // A non-string or wrong-network address (bc1… on signet) never paints either.
  if (listingPaysBuilder(p) && p.pay_to_verified !== true) {
    if (p.pay_to_address) {
      rows.push(
        `<p class="donate-lede">This pay-to is not shown. The signature does not match this listing.</p>`,
      );
    }
  } else if (onchainPaymentsEnabled() && listingPaysBuilder(p) && p.pay_to_address) {
    rows.push(onChainEscrowRowHtml(p.pay_to_address, "Pay the builder", "Copied."));
  }
  const escrowText = escrowAddressText(p.escrow_address);
  if (
    onchainPaymentsEnabled() &&
    !listingPaysBuilder(p) &&
    escrowText &&
    escrowAddressMatchesNetwork(escrowText) &&
    !opts?.hideEscrow &&
    !isClosedToFundsStatus(p.status)
  ) {
    rows.push(onChainEscrowRowHtml(escrowText));
  }

  // An all-zero txid is a placeholder, not a real transaction: no explorer link or copy.
  if (p.submission_fee_txid && !/^0+$/.test(p.submission_fee_txid)) {
    const tx = p.submission_fee_txid;
    const short = `${tx.slice(0, 8)}…${tx.slice(-8)}`;
    rows.push(`<div class="onchain-row">
      <span class="onchain-label">Submission fee</span>
      <div class="onchain-value">
        <code class="mono" title="${escapeHtml(tx)}">${escapeHtml(short)}</code>
        <span class="onchain-actions">
          ${explorerLink(`${MEMPOOL_WEB}/tx/${tx}`, "Explorer")}
          ${copyBtn(tx, "txid")}
        </span>
      </div>
    </div>`);
  }

  if (!listingPaysBuilder(p) && p.escrow_index != null) {
    rows.push(`<div class="onchain-row onchain-row-inline">
      <span class="onchain-label">Escrow index</span>
      <span class="onchain-inline-value">${escapeHtml(String(p.escrow_index))}</span>
    </div>`);
  }

  if (!rows.length) return "";
  return `<details class="proposal-onchain">
    <summary>On-chain details</summary>
    <div class="onchain-panel">${rows.join("")}</div>
  </details>`;
}


/**
 * One line. Names only for public credit. No sitewide leaderboard.
 * `countText` is the page's single funder count (funderCountText over the same
 * contributions the Funders list shows); without it, `funder_count` is used.
 */
export function funderConcentrationLine(
  c: {
    top_share_bps?: number;
    unattributed_bps?: number;
    funder_count?: number;
    top_name?: string;
  },
  countText?: string,
): string {
  const count =
    countText ??
    (c.funder_count
      ? `${c.funder_count} ${c.funder_count === 1 ? "funder" : "funders"}`
      : "");
  if (!count) return "";
  const top = Math.round((c.top_share_bps || 0) / 100);
  const anon = Math.round((c.unattributed_bps || 0) / 100);
  const who = displayIdentity(c.top_name) || "Largest funder";
  // No "Largest funder 0%" when every gift is anonymous.
  const bits = [
    top > 0 ? `${who} ${top}%` : "",
    anon > 0 ? `unattributed ${anon}%` : "",
    count,
  ].filter(Boolean);
  return bits.join(" · ");
}

/** Quiet meta line: created date, id, type, claim mode, and tags (status/byline live elsewhere). */
export function metaChipsHtml(p: Proposal): string {
  const bits: string[] = [];
  const created = timeAgoHtml(p.created_at);
  if (created) bits.push(created);
  if (p.id) {
    bits.push(`<span class="mono proposal-meta-id">${escapeHtml(p.id)}</span>`);
  }
  const type = String(p.proposal_type || "bounty").toLowerCase();
  bits.push(`<span class="proposal-meta-chip">${escapeHtml(type === "direct" ? "Campaign" : "Bounty")}</span>`);
  if (p.endowment_funded) {
    bits.push(
      `<a class="proposal-meta-chip proposal-meta-chip-endowment" href="${href("/endowment")}" title="Proposed endowment">Proposed</a>`,
    );
  }
  // Live-updated from applications API in bindBuilderPanel.
  const claimChip = claimModeHeroChipHtml(p);
  if (claimChip) bits.push(claimChip);
  for (const tag of (p.tags || []).map((item) => item.trim()).filter(Boolean).slice(0, 12)) {
    bits.push(`<span class="proposal-meta-chip proposal-tag">${escapeHtml(tag)}</span>`);
  }
  if (!bits.length) return "";
  return `<div class="proposal-meta-line">${bits.join('<span class="proposal-meta-sep" aria-hidden="true">·</span>')}</div>`;
}

export function refundRegisterHtml(proposalId: string | null, signedIn = false): string {
  if (!proposalId) return "";
  return `<div class="refund-panel" id="refund-panel">
    <h3 class="milestones-title">Register refund</h3>
    <p class="muted">Sign in, then set a refund address. Use your donation receipt.</p>
    <div id="refund-status" class="lifecycle-banner" hidden>
      <span class="lifecycle-k">Your contributions</span>
      <p id="refund-status-body" class="muted"></p>
      <ul id="refund-status-list" class="kh-verify-outputs"></ul>
    </div>
    <div id="refund-register-form">
      <fieldset class="field">
        <span>Rail</span>
        <label class="radio-row"><input type="radio" name="refund_rail" value="onchain" checked /> On-chain</label>
        <label class="radio-row"><input type="radio" name="refund_rail" value="lightning" /> Lightning</label>
      </fieldset>
      <div id="refund-onchain-fields">
        <label class="donate-amount-label" for="refund-txid">Funding txid</label>
        <input id="refund-txid" class="donate-amount mono" type="text" maxlength="64" />
        <label class="donate-amount-label" for="refund-vout">Vout</label>
        <input id="refund-vout" class="donate-amount mono" type="number" min="0" value="0" />
      </div>
      <div id="refund-ln-fields" hidden>
        <label class="donate-amount-label" for="refund-swap-id">Swap id</label>
        <input id="refund-swap-id" class="donate-amount mono" type="text" placeholder="From Lightning donate receipt" />
      </div>
      <label class="donate-amount-label" for="refund-address">Refund address</label>
      <input id="refund-address" class="donate-amount mono" type="text" placeholder="bc1… or tb1…" />
      <button type="button" class="btn" id="refund-submit">Register</button>
    </div>
    <p class="muted" id="refund-msg" hidden></p>
  </div>
  ${refundSignHtml(signedIn)}`;
}

export function ballotPanelHtml(proposalId: string | null): string {
  if (!proposalId) return "";
  return `<div class="ballot-panel" id="ballot-panel" data-proposal-id="${escapeHtml(proposalId)}">
    <h3 class="review-panel-title">Donor vote</h3>
    <p class="muted" id="ballot-status">Loading…</p>
    <div id="ballot-actions" class="review-actions" hidden>
      <button type="button" class="btn" data-ballot-opt="extend">Extend</button>
      <button type="button" class="btn ghost" data-ballot-opt="refund">Refund</button>
      <button type="button" class="btn ghost" data-ballot-opt="redirect">Move funds…</button>
    </div>
    <p class="muted" id="ballot-redirect-note">Moving remaining funds can take a few days.</p>
    <p class="builder-msg" id="ballot-msg" hidden></p>
  </div>`;
}

/** Deliverable link chip when present on the proposal record. */
export function deliverableChipHtml(url: string | null | undefined): string {
  if (!url?.startsWith("https://")) return "";
  return `<div class="deliverable-chip">
    <span class="lifecycle-k">Deliverable</span>
    <a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(url.replace(/^https:\/\//, ""))}</a>
  </div>`;
}

function formatMilestoneDeadline(iso: string): string {
  // formatDate keeps 'YYYY-MM-DD' on its calendar day in every zone.
  return formatDate(iso);
}

function milestoneDueHtml(
  iso: string,
  nowMs = Date.now(),
  opts?: { hideOverdue?: boolean; unraised?: boolean },
): string {
  const due = formatMilestoneDeadline(iso);
  const ahead = formatTimeAhead(iso, nowMs);
  // Nothing raised yet: a past date isn't anyone's late delivery.
  const overdue = Boolean(
    ahead && parseDateValue(iso).getTime() < nowMs && ahead.text !== "due today",
  );
  let rel = "";
  if (ahead && !(opts?.hideOverdue && overdue)) {
    const planned = overdue && opts?.unraised;
    const relText = overdue
      ? planned
        ? "Planned date passed"
        : "Due date passed"
      : ahead.text;
    rel = ` <span class="milestone-rail-due-rel${planned ? " muted" : ""}">· ${escapeHtml(relText)}</span>`;
  }
  const title = ahead?.title || due;
  return `<time class="milestone-rail-due" datetime="${escapeHtml(iso)}" title="${escapeHtml(title)}">Due ${escapeHtml(due)}${rel}</time>`;
}

/** Created-by byline with profile link when a site username is present. */
export function proposerBylineHtml(
  proposer: Proposal["proposer"] | null | undefined,
  profileHref: (username: string) => string,
  opts?: {
    proposer_type?: string | null;
    orgHref?: (login: string) => string;
  },
): string {
  if (!proposer) return "";
  const isOrg = String(opts?.proposer_type || "").toLowerCase() === "org";
  const github = proposer.github?.trim();
  if (isOrg && github) {
    const hrefFn = opts?.orgHref;
    const link = hrefFn
      ? hrefFn(github)
      : `https://github.com/${encodeURIComponent(github)}`;
    return `<span class="proposal-byline">
      ${orgAvatarSlotHtml(github)}
      <span class="proposal-byline-label">by</span>
      <a class="proposal-byline-link" href="${escapeHtml(link)}">${escapeHtml(github)}</a>
    </span>`;
  }
  const username = proposer.username?.trim();
  if (username) {
    return `<span class="proposal-byline">
      ${avatarSlotHtml(username)}
      <span class="proposal-byline-label">by</span>
      <a class="proposal-byline-link" href="${profileHref(username)}">${escapeHtml(username)}</a>
    </span>`;
  }
  if (github) {
    return `<span class="proposal-byline">
      <span class="proposal-byline-label">by</span>
      <a class="proposal-byline-link" href="https://github.com/${escapeHtml(github)}" target="_blank" rel="noreferrer noopener">${escapeHtml(github)}</a>
    </span>`;
  }
  return "";
}

export function milestonesHtml(
  milestones: ProposalMilestone[],
  nowMs = Date.now(),
  opts?: { hideOverdue?: boolean; unraised?: boolean },
): string {
  if (!milestones.length) return "";
  const total = milestones.reduce(
    (s, m) => s + (Number(m.allocation_sats) || 0),
    0,
  );
  return `<section class="proposal-milestones" aria-labelledby="milestones-heading">
    <header class="proposal-milestones-head">
      <h2 id="milestones-heading" class="proposal-block-title">Planned milestone payouts</h2>
      <p class="proposal-block-lede">${escapeHtml(formatSats(total))} allocated across ${milestones.length} stage${milestones.length === 1 ? "" : "s"}</p>
    </header>
    <ol class="milestone-rail">
      ${milestones
        .map((m, i) => {
          const due = m.deadline
            ? milestoneDueHtml(String(m.deadline), nowMs, opts)
            : "";
          const moreBits: string[] = [];
          if (m.verification) {
            moreBits.push(
              `<p class="milestone-rail-verify"><span class="milestone-rail-k">Verify</span> ${linkifyText(m.verification)}</p>`,
            );
          }
          if (m.out_of_scope) {
            moreBits.push(
              `<p class="milestone-rail-oos"><span class="milestone-rail-k">Out of scope</span> ${linkifyText(m.out_of_scope)}</p>`,
            );
          }
          if (m.dependencies?.length) {
            moreBits.push(
              `<p class="milestone-rail-deps"><span class="milestone-rail-k">Depends on</span> ${linkifyText(m.dependencies.join(", "))}</p>`,
            );
          }
          return `<li class="milestone-rail-item">
          <div class="milestone-rail-marker" aria-hidden="true">${i + 1}</div>
          <div class="milestone-rail-body">
            <div class="milestone-rail-meta">
              <span class="milestone-rail-sats sats">${escapeHtml(formatSats(m.allocation_sats))}</span>
              ${due}
            </div>
            <p class="milestone-rail-deliverable">${linkifyText(m.deliverable)}</p>
            ${
              moreBits.length
                ? `<details class="milestone-more"><summary>Details</summary>${moreBits.join("")}</details>`
                : ""
            }
          </div>
        </li>`;
        })
        .join("")}
    </ol>
  </section>`;
}

function dependsOnItemsHtml(
  items: { kind: string; label: string; ref?: string; note?: string }[],
): string {
  return `<ul class="dep-list">${items
    .map((d) => {
      const kind = d.kind === "external" ? "external" : "plebly";
      let ref = "";
      if (d.ref) {
        if (/^https?:\/\//i.test(d.ref)) {
          ref = `<a href="${escapeHtml(d.ref)}" target="_blank" rel="noreferrer noopener">${escapeHtml(d.ref)}</a>`;
        } else if (kind === "plebly") {
          const path = pleblyDepHref(d.ref);
          ref = path
            ? `<a class="mono" href="${proposalHref(path)}">${escapeHtml(d.ref)}</a>`
            : `<span class="mono">${escapeHtml(d.ref)}</span>`;
        } else {
          ref = `<span class="mono">${linkifyText(d.ref)}</span>`;
        }
      }
      return `<li class="dep-list-item">
        <div class="dep-list-head">
          <span class="pill">${escapeHtml(depKindLabel(kind))}</span>
          <strong>${linkifyText(d.label)}</strong>
        </div>
        ${ref ? `<p class="dep-list-ref">${ref}</p>` : ""}
        ${d.note ? `<p class="dep-list-note">${linkifyText(d.note)}</p>` : ""}
      </li>`;
    })
    .join("")}</ul>`;
}

function relatedWorkItemsHtml(
  items: { label: string; url: string; note?: string }[],
): string {
  return `<ul class="dep-list">${items
    .map((d) => {
      const labelMatchesUrl =
        d.label.trim().toLowerCase() === d.url.trim().toLowerCase();
      const href = (() => {
        try {
          const u = new URL(d.url.trim());
          if (u.protocol !== "http:" && u.protocol !== "https:") return null;
          return escapeHtml(d.url.trim());
        } catch {
          return null;
        }
      })();
      if (!href) {
        return `<li class="dep-list-item"><div class="dep-list-head"><strong>${escapeHtml(d.label)}</strong></div></li>`;
      }
      return `<li class="dep-list-item">
        <div class="dep-list-head">
          <a href="${href}" target="_blank" rel="noreferrer noopener"><strong>${escapeHtml(d.label)}</strong></a>
        </div>
        ${
          labelMatchesUrl
            ? ""
            : `<p class="dep-list-ref muted mono"><a href="${href}" target="_blank" rel="noreferrer noopener">${href}</a></p>`
        }
        ${d.note ? `<p class="dep-list-note">${linkifyText(d.note)}</p>` : ""}
      </li>`;
    })
    .join("")}</ul>`;
}

export function dependsOnHtml(
  items: { kind: string; label: string; ref?: string; note?: string }[],
): string {
  if (!items?.length) return "";
  return `<section class="proposal-deps" aria-labelledby="depends-on-heading">
    <h2 id="depends-on-heading" class="proposal-block-title">Depends on</h2>
    <p class="proposal-block-lede">Blocking work this project needs first</p>
    ${dependsOnItemsHtml(items)}
  </section>`;
}

export function relatedWorkHtml(
  items: { label: string; url: string; note?: string }[],
): string {
  if (!items?.length) return "";
  return `<section class="proposal-deps" aria-labelledby="related-work-heading">
    <h2 id="related-work-heading" class="proposal-block-title">Related work</h2>
    <p class="proposal-block-lede">Prior art and external context</p>
    ${relatedWorkItemsHtml(items)}
  </section>`;
}

/** Combined context band: blocking deps + related work, one section. */
export function proposalContextHtml(
  dependsOn: { kind: string; label: string; ref?: string; note?: string }[],
  relatedWork: { label: string; url: string; note?: string }[],
): string {
  if (!dependsOn?.length && !relatedWork?.length) return "";
  return `<section class="proposal-context" aria-labelledby="context-heading">
    <h2 id="context-heading" class="proposal-block-title">Context</h2>
    ${
      dependsOn.length
        ? `<div class="proposal-context-group">
      <h3 class="proposal-context-sub">Depends on</h3>
      <p class="proposal-block-lede">Blocking work this project needs first</p>
      ${dependsOnItemsHtml(dependsOn)}
    </div>`
        : ""
    }
    ${
      relatedWork.length
        ? `<div class="proposal-context-group">
      <h3 class="proposal-context-sub">Related work</h3>
      <p class="proposal-block-lede">Prior art and external context</p>
      ${relatedWorkItemsHtml(relatedWork)}
    </div>`
        : ""
    }
  </section>`;
}

export function userMatchesProposer(
  user: {
    id?: string;
    username?: string;
    github?: string;
    x?: string;
    nostr?: string;
    github_orgs?: GithubOrgAttestation[];
  } | null,
  proposer: {
    username?: string | null;
    github?: string | null;
    x?: string | null;
    nostr?: string | null;
    agent?: string | null;
    id?: string | null;
  } | null | undefined,
  proposerType?: string | null,
): boolean {
  if (!user || !proposer) return false;
  const norm = (v: unknown) =>
    String(v || "")
      .toLowerCase()
      .replace(/^@/, "")
      .trim();
  const proposerId = String(proposer.id || "").trim();
  if (proposerId && user.id && proposerId === user.id) return true;

  if (String(proposerType || "").toLowerCase() === "org") {
    const orgLogin = norm(proposer.github);
    if (!orgLogin) return false;
    return isFreshLinkedOrgAdmin(user, orgLogin);
  }

  const pairs: [string, string][] = [
    [norm(user.username), norm(proposer.username)],
    [norm(user.github), norm(proposer.github)],
    [norm(user.x), norm(proposer.x)],
    [norm(user.nostr), norm(proposer.nostr)],
  ];
  return pairs.some(([a, b]) => Boolean(a && b && a === b));
}

export function canEditProposal(
  user: {
    id?: string;
    username?: string;
    github?: string;
    x?: string;
    nostr?: string;
    github_orgs?: GithubOrgAttestation[];
  } | null,
  proposer: {
    username?: string | null;
    github?: string | null;
    x?: string | null;
    nostr?: string | null;
    agent?: string | null;
    id?: string | null;
  } | null | undefined,
  status: string,
  proposerType?: string | null,
): boolean {
  if (!EDITABLE_PROPOSAL_STATUSES.has(status)) return false;
  return userMatchesProposer(user, proposer, proposerType);
}

function verificationStepsHtml(body: string): string | null {
  const items = body
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^\d+\.\s+/.test(l))
    .map((l) => l.replace(/^\d+\.\s+/, "").trim());
  if (items.length < 2) return null;
  return `<ol class="verify-steps">${items
    .map((item) => `<li>${linkifyText(item)}</li>`)
    .join("")}</ol>`;
}

export function sectionBodyHtml(title: string, body: string, renderMd: (s: string) => string): string {
  const key = title.toLowerCase();
  if (key === "verification") {
    const steps = verificationStepsHtml(body);
    if (steps) return steps;
  }
  return `<div class="prose-rich">${renderMd(body)}</div>`;
}

export { bindProposalCopyButtons } from "./proposal-copy-buttons";
