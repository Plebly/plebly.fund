import { isSharedEscrow } from "./escrow-shared";
import { listingPaysBuilder } from "./listing-route";
import {
  acceptClaimApplication,
  acceptClaimCollaboratorInvite,
  addWatch,
  applyClaimStatusToProposal,
  claimWindowDaysLeft,
  fetchClaimApplications,
  fetchClaimParams,
  fetchPayIntent,
  fetchClaimStatus,
  fetchGithubFollowing,
  fetchPayoutStatus,
  inviteClaimCollaborator,
  isOpenToClaim,
  rejectClaimApplication,
  removeWatch,
  requestClaimExtension,
  searchGithubUsers,
  flagProposalClose,
  isClosedToFundsStatus,
  markProposalDone,
  submitAbandonedChallenge,
  submitCheckpoint,
  submitClaim,
  submitDeliverable,
  withdrawClaimApplication,
  type ClaimApplicationsResponse,
  type ClaimParams,
  type ClaimStatus,
  type PayoutStatus,
} from "./builder";
import {
  claimModeHeroChipHtml,
  relativeTimeLeft,
  refreshClaimModeChips,
  refreshRelDeadlines,
} from "./claim-mode-ui";
import {
  CLAIM_BOND_SATS,
  CLAIM_FLOOR_SATS,
  WORKERS_API,
  addressHrp,
  escrowAddressMatchesNetwork,
  creatorLightningUiAllowed,
  lightningAddressRequired,
  onchainPaymentsEnabled,
  lightningUiAllowed,
  mempoolWeb,
  networkLabel,
  isFundableStatus,
} from "./config";
import { authFetch, loginChoicesHtml, updateProfile } from "./auth";
import type { AuthUser } from "./auth";
import { confirmAction, promptText } from "./confirm-modal";
import { runBusy } from "./form-busy";
import { bindFeePay, feePayHtml, type FeePayBinding } from "./fee-pay";
import { btnWithIcon, solidIcon } from "./icons";
import { safeHrefAttr } from "./social-links";
import {
  BOUNTY_ONCHAIN_PAYOUT_ERROR,
  isLightningPayoutDestination,
  payoutLooksValid,
  type PayoutRail,
} from "./payout-destination";
import {
  avatarSlotHtml,
  hydrateAvatarSlots,
  orgAvatarSlotHtml,
} from "./profile-avatars";
import {
  applicationsPanelHtml,
  collaboratorsPanelHtml,
} from "./claimer-track-ui";
import { freshLinkedOrgs } from "./github-orgs-client";
import { avatarImgHtml } from "./media";
import { lightningPaySignMessage, payToSignMessage } from "./pay-to";
import { href, orgHref, profileHref } from "./router";
import { tosCheckboxHtml } from "./tos-modal";
import {
  donateClosedNoteHtml,
  donateClosedReason,
  escrowClosedNoteHtml,
} from "./donate-closed-note";
import {
  claimStructuredState,
  isCatalogDonateBlocked,
  escrowAddressText,
  isCatalogEscrowHidden,
  isClaimViewDonateAllowed,
  isStructuredTerminalOrUnknown,
  nextActionCardHtml,
  nextActionMoreHtml,
  resolveNextAction,
  type NextButton,
} from "./next-action";
import { balanceAddressFor } from "./mempool";
import {
  sessionIsClaimStatusFulfiller,
  sessionMatchesClaimer,
  sessionMatchesPendingClaim,
} from "./claimer-match";
import {
  closeDonateModalWhenBlocked,
  donateMobileCtaHtml,
  donateTriggerHtml,
  getDonateChromeContext,
  mountDonateChromeWhenEscrowKnown,
  donateResultIsCurrent,
  onChainEscrowRowHtml,
  proposalReceiveAddress,
  setDonateChromeContext,
  bindDonateModal,
  projectOutcomeHtml,
  proposalStepperHtml,
  statusPillHtml,
  updateProposalFundingBar,
  userMatchesProposer,
} from "./proposal-ui";
import type { Proposal } from "./types";
import { sanitizePublicError } from "./public-errors";
import { escapeHtml, formatSats } from "./util";
import { fetchReviewerMe } from "./reviewers";
import {
  deliverableFormHtml,
  renderClaimStatusBody,
} from "./builder-claim-status";

export {
  applicationsPanelHtml,
  claimerIdentityHtml,
  claimerTrackHtml,
} from "./claimer-track-ui";

export {
  sessionIsClaimer,
  sessionIsClaimStatusFulfiller,
} from "./claimer-match";

function watchBtnHtml(watching: boolean): string {
  return watching
    ? btnWithIcon("eye-slash", "Unwatch")
    : btnWithIcon("eye", "Watch");
}

function formatUtcDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function payoutStatusCardHtml(s: PayoutStatus): string {
  const amount =
    typeof s.payout_sats === "number" ? formatSats(s.payout_sats) : "";
  const freeze = s.freeze_at ? formatUtcDay(s.freeze_at) : "";
  let body = "";
  if (s.state === "need_destination") {
    body = `Add a payout address in Account.`;
  } else if (s.state === "accruing") {
    body = `<strong>${escapeHtml(amount)}</strong> this month. Paid after ${escapeHtml(freeze)}.`;
  } else if (s.state === "frozen") {
    body = `This month’s payout is being signed.`;
  } else if (s.state === "settled") {
    const tx = s.settle_txid
      ? ` <a href="${escapeHtml(mempoolTxUrl(s.settle_txid))}" target="_blank" rel="noreferrer">View payment</a>`
      : "";
    body = `Paid.${tx}`;
  } else if (s.state === "blocked") {
    body = `Payout paused while donors vote.`;
  } else if (s.proposal_type === "bounty") {
    body = `Paid after the work is approved.`;
  } else {
    body = `Waiting on donations.`;
  }
  return `<section class="payout-status-card" aria-label="Next payout">
    <h3 class="payout-status-title">Next payout</h3>
    <p class="builder-status">${body}</p>
  </section>`;
}

function claimBtnHtml(disabled = false, direct = false): string {
  const label = direct ? "Apply" : "Apply with bond";
  return `<button type="button" class="btn" id="builder-claim"${disabled ? " disabled" : ""}>${btnWithIcon("handshake", label)}</button>`;
}

function mempoolTxUrl(txid: string): string {
  return `${mempoolWeb()}/tx/${txid}`;
}

export function builderPanelHtml(
  p: Proposal,
  balance: number | undefined,
  watching: boolean,
  user?: AuthUser | null,
): string {
  const first = resolveNextAction({
    proposal: { ...p, balance_sats: balance ?? p.balance_sats },
    user,
  });
  const isDirect = String(p.proposal_type || "bounty") === "direct";
  const directPay = listingPaysBuilder(p);
  const payoutLede = directPay
    ? "Donors pay your Lightning Address if you are awarded."
    : "One destination for bond refunds and, if you win and finish, escrow payout. Not the fee/bond pay address.";
  // Claim-view-first: suppress Donate button at first paint — claim view hasn't loaded yet.
  // The Donate button will be added after claim check passes in bindBuilderPanel.
  const firstPaintAction = first.button === "donate" ? { ...first, button: null as NextButton | null } : first;
  const firstPaint = `${nextActionCardHtml(firstPaintAction)}
      ${isDirect ? `<div id="direct-deliverable-slot"></div>` : `<div id="claim-apps-host"></div>`}`;

  if (isDirect) {
    return `<div class="builder-panel" id="builder" data-funding-route="${directPay ? "direct-builder" : "multisig"}">
    <div class="builder-actions">
      <button type="button" class="btn ghost next-card-watch" id="builder-watch" data-watching="${watching ? "1" : "0"}">${watchBtnHtml(watching)}</button>
    </div>
    <div id="payout-status-slot" class="payout-status-slot" hidden></div>
    <div id="builder-body" class="builder-body">
      ${firstPaint}
    </div>
    <p class="builder-msg" id="builder-msg" hidden></p>
    <div id="ai-review-slot" hidden></div>
  </div>`;
  }

  return `<div class="builder-panel" id="builder" data-funding-route="${directPay ? "direct-builder" : "multisig"}">
    <div class="builder-actions">
      <button type="button" class="btn ghost next-card-watch" id="builder-watch" data-watching="${watching ? "1" : "0"}">${watchBtnHtml(watching)}</button>
    </div>
    <div id="payout-status-slot" class="payout-status-slot" hidden></div>
    <div id="builder-body" class="builder-body">
      ${firstPaint}
    </div>
    <p class="builder-msg" id="builder-msg" hidden></p>
    <div id="ai-review-slot" hidden></div>
    <div class="site-modal" id="builder-claim-modal" hidden>
      <div class="site-modal-backdrop" data-close-claim tabindex="-1" aria-hidden="true"></div>
      <div class="site-modal-card builder-claim-card" role="dialog" aria-modal="true" aria-labelledby="claim-modal-title">
        <button type="button" class="site-modal-close" id="claim-close" aria-label="Close">${solidIcon("xmark")}</button>
        <h3 id="claim-modal-title">${directPay ? "Apply" : "Apply with bond"}</h3>
        <p id="claim-modal-step" class="builder-claim-hint muted">Step 1 of ${directPay ? "3" : "4"} — Who</p>
        <p id="claim-modal-awareness" class="builder-claim-hint">${directPay ? "Review current applicants before you apply." : "Review current applicants before paying the bond."}</p>

        <div class="claim-modal-section" id="claim-step-who">
          <fieldset class="field">
            <span>Apply as</span>
            <label class="radio-row"><input type="radio" name="claimer_type" value="individual" checked /> Me (individual)</label>
            <label class="radio-row"><input type="radio" name="claimer_type" value="org" id="claimer-type-org" /> GitHub org (linked admin)</label>
            <div id="claim-org-slot" hidden>
              <div id="claim-org-preview" class="claim-org-preview"></div>
              <select id="claim-org-login" class="donate-amount mono" aria-label="Linked GitHub org">
                <option value="">Select a linked org…</option>
              </select>
              <p class="builder-claim-hint muted" id="claim-org-hint">
                Resync orgs on <a href="${href("/account", "", "#account-orgs")}">Account</a> (GitHub <code>read:org</code>).
              </p>
            </div>
          </fieldset>
        </div>

        <div class="claim-modal-section claim-refund" id="claim-step-refund" hidden>
          <p class="claim-refund-lede" id="claim-payout-hint" tabindex="-1">
            ${payoutLede}
          </p>

          ${
            directPay
              ? ""
              : `<div class="claim-refund-rules" role="group" aria-label="Bond refund conditions">
            <section class="claim-refund-rules-col" aria-labelledby="claim-refund-when-title">
              <h5 class="claim-refund-rules-title" id="claim-refund-when-title">Bond returned</h5>
              <ul class="claim-refund-list claim-refund-list-yes">
                <li>You withdraw before award</li>
                <li>Proposer rejects you</li>
                <li>Someone else is awarded</li>
                <li>You complete successfully</li>
              </ul>
            </section>
            <section class="claim-refund-rules-col" aria-labelledby="claim-refund-never-title">
              <h5 class="claim-refund-rules-title claim-refund-rules-title-warn" id="claim-refund-never-title">Bond forfeited</h5>
              <ul class="claim-refund-list claim-refund-list-no">
                <li>Claim window expires</li>
                <li>Checkpoint abandoned</li>
                <li>Final reject / rebuttal ends</li>
              </ul>
            </section>
          </div>`
          }

          <fieldset class="claim-refund-rail" id="claim-payout-rail">
            <legend class="claim-refund-legend" id="claim-rail-legend">Receive via</legend>
            <div class="claim-refund-rails">
              <label class="claim-refund-rail-card is-active">
                <input type="radio" name="claim_payout_rail" value="onchain" checked />
                <span class="claim-refund-rail-kicker">Bitcoin</span>
                <span class="claim-refund-rail-name">On-chain</span>
                <span class="claim-refund-rail-meta mono">${addressHrp()}…</span>
              </label>
            </div>
            <p class="claim-refund-dest-hint muted" id="claim-ln-rail-note">
              ${
                directPay
                  ? onchainPaymentsEnabled()
                    ? "Donors pay this address on-chain if you are awarded. Use a P2WPKH address."
                    : "This address signs the listing. Donors pay the Lightning Address. Use a P2WPKH address."
                  : "Bounty payouts must be an on-chain address so they can be baked into a presigned PSBT. Lightning Address and LNURL are for Direct campaigns only."
              }
            </p>
          </fieldset>

          <div class="claim-refund-dest">
            <label class="donate-amount-label" for="claim-payout" id="claim-payout-label">On-chain address</label>
            <input
              id="claim-payout"
              class="donate-amount mono"
              type="text"
              inputmode="text"
              autocomplete="off"
              spellcheck="false"
              autocapitalize="off"
              placeholder="${addressHrp()}…"
              aria-describedby="claim-payout-desc"
            />
            <p class="claim-refund-dest-hint muted" id="claim-payout-desc">
              Wallet you control on ${networkLabel()}.
            </p>
          </div>
          ${
            directPay
              ? `<div class="claim-refund-dest" id="claim-pay-to-sign">
            <p class="claim-refund-dest-hint muted">Sign this exact message with that address in Sparrow or Electrum. Donors see it only when the signature matches. Use a P2WPKH address.</p>
            <code class="mono" id="claim-pay-to-message"></code>
            <label class="donate-amount-label" for="claim-pay-to-signature">Signature</label>
            <textarea id="claim-pay-to-signature" class="donate-amount mono" rows="3" autocomplete="off" spellcheck="false"></textarea>
          </div>
          ${
            creatorLightningUiAllowed()
              ? `<div class="claim-refund-dest" id="claim-ln-sign">
            <label class="donate-amount-label" for="claim-ln-address">Lightning Address${lightningAddressRequired() ? "" : " (optional)"}</label>
            <input id="claim-ln-address" class="donate-amount mono" type="text" autocomplete="off" spellcheck="false" placeholder="you@wallet.com or lnurl1…" />
            <p class="claim-refund-dest-hint muted">${
              lightningAddressRequired()
                ? "Donors pay this address if you are awarded. Sign the message with the same on-chain address."
                : "Donors can also pay this address if you are awarded. Sign the message with the same on-chain address."
            }</p>
            <code class="mono" id="claim-ln-message"></code>
            <label class="donate-amount-label" for="claim-ln-signature">Lightning signature</label>
            <textarea id="claim-ln-signature" class="donate-amount mono" rows="3" autocomplete="off" spellcheck="false"></textarea>
          </div>`
              : ""
          }`
              : ""
          }

          <label class="claim-refund-ack" for="claim-payout-ack">
            <input type="checkbox" id="claim-payout-ack" />
            <span id="claim-payout-ack-label">${
              directPay
                ? `I control this on-chain address and can receive on ${networkLabel()}.`
                : "I control this destination and can receive the refund or payout."
            }</span>
          </label>
        </div>

        <div class="claim-modal-section" id="claim-bond-slot" hidden></div>

        <div class="claim-modal-section" id="claim-finalize" hidden>
          <label class="donate-amount-label" for="claim-note">Note (optional)</label>
          <input id="claim-note" class="donate-amount" type="text" maxlength="200" placeholder="Short note for reviewers" />
          ${tosCheckboxHtml("claim-tos-ack")}
        </div>
        <p class="builder-msg" id="claim-modal-msg" hidden></p>
        <div class="donate-actions claim-modal-actions">
          <button type="button" class="btn ghost" id="claim-back" hidden>Back</button>
          <button type="button" class="btn" id="claim-next">Continue</button>
          <button type="button" class="btn" id="claim-confirm" hidden>Submit application</button>
          <button type="button" class="btn ghost" id="claim-cancel">Cancel</button>
        </div>
      </div>
    </div>
  </div>`;
}

function fundsAccountHref(): string {
  return href("/account", "?tab=funds");
}

function fundsAccountLinkHtml(label = "Account → Funds"): string {
  return `<a href="${fundsAccountHref()}">${escapeHtml(label)}</a>`;
}

function setMsg(
  el: HTMLElement | null,
  text: string | null,
  cls = "",
  opts?: { html?: boolean },
): void {
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = "";
    el.className = "builder-msg";
    return;
  }
  el.hidden = false;
  const out =
    cls === "error"
      ? sanitizePublicError(text, "Something went wrong. Try again in a few minutes.")
      : text;
  if (opts?.html) el.innerHTML = out;
  else el.textContent = out;
  el.className = `builder-msg ${cls}`.trim();
}

function setWatchBtn(btn: HTMLButtonElement, watching: boolean): void {
  btn.dataset.watching = watching ? "1" : "0";
  btn.innerHTML = watchBtnHtml(watching);
}

function workboardSettingsHtml(enabled: boolean): string {
  return `<div class="workboard-settings" id="workboard-settings">
    <label class="radio-row workboard-toggle">
      <input type="checkbox" id="workboard-enabled" ${enabled ? "checked" : ""} />
      Workboard for claim team
    </label>
    <p class="builder-claim-hint muted">Non-public discussion for proposer, claimer, and collaborators. Default on.</p>
  </div>`;
}

async function bindWorkboardSettings(
  root: ParentNode,
  proposalId: string,
  isProposer: boolean,
  state: string,
): Promise<void> {
  const host = root.querySelector<HTMLElement>("#workboard-settings-host");
  if (
    !host ||
    !isProposer ||
    !WORKERS_API ||
    !(state === "claimed" || state === "in_review")
  ) {
    return;
  }
  const api = WORKERS_API.replace(/\/$/, "");
  let enabled = true;
  try {
    const metaRes = await authFetch(
      `${api}/workboard/${encodeURIComponent(proposalId)}/meta`,
    );
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as {
        enabled?: boolean;
        is_participant?: boolean;
      };
      if (typeof meta.enabled === "boolean") enabled = meta.enabled;
    }
  } catch {
    /* default on */
  }
  host.innerHTML = workboardSettingsHtml(enabled);
  const checkbox = host.querySelector<HTMLInputElement>("#workboard-enabled");
  checkbox?.addEventListener("change", async () => {
    const next = Boolean(checkbox.checked);
    checkbox.disabled = true;
    try {
      const res = await authFetch(
        `${api}/workboard/${encodeURIComponent(proposalId)}/settings`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: next }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        checkbox.checked = !next;
        throw new Error(data.error || "Could not update workboard.");
      }
      window.dispatchEvent(
        new CustomEvent("plebly:workboard-settings", {
          detail: { proposalId, enabled: next },
        }),
      );
    } catch {
      checkbox.checked = !next;
    } finally {
      checkbox.disabled = false;
    }
  });
}

function revealReviewHost(host: Element): void {
  const has = host.querySelector(
    ".ai-review-card, #review-panel, .rebuttal-panel, .refund-panel, .ballot-panel",
  );
  if (host instanceof HTMLElement) host.hidden = !has;
  const jump = document.querySelector<HTMLAnchorElement>("#review-side-link");
  if (!jump) return;
  jump.hidden = !has;
  if (!has) return;
  // Ballot sync owns the jump label once a decision has painted.
  if (jump.dataset.ballotChrome === "1") return;
  jump.textContent = host.querySelector("#review-panel")
    ? "In review"
    : host.querySelector(".rebuttal-panel")
      ? "Rebuttal"
      : host.querySelector(".ballot-panel")
        ? "Donor vote"
        : host.querySelector(".refund-panel")
          ? "Refund"
          : "Review";
}

/**
 * After claim-status merges, keep the AI card and #review-panel in the
 * main-column review section. Catalog first-paint often lacks those flags.
 */
async function syncHybridReviewUi(
  root: ParentNode,
  proposal: Proposal,
  status: ClaimStatus,
  user: AuthUser | null,
): Promise<void> {
  const host =
    root.querySelector("#proposal-review") ||
    document.querySelector("#proposal-review");
  if (!host || !proposal.id) return;

  const {
    aiReviewCardHtml,
    isDemotedAiOutcome,
    reviewPanelHtml,
    bindReviewPanel,
    suppressFlagForClosedBallot,
  } = await import("./review-panel");

  const st = String(status.state || proposal.status || "");
  const donor =
    status.donor_review_status ?? proposal.donor_review_status ?? null;
  const wantPanel =
    st === "in_review" && Boolean(proposal.id) && donor !== "window_open";

  const ai = status.ai_review || proposal.ai_review;
  // Finished projects: no "needs human review" card after the fact.
  const finished = st === "completed" || st === "bounty_settled";
  if (ai && finished) {
    host.querySelectorAll(":scope > .ai-review-card").forEach((el) => el.remove());
  } else if (ai) {
    // Skipped / unavailable cards tuck under the ballot — do not mount a
    // competing outer card when the review panel will own them.
    if (wantPanel && isDemotedAiOutcome(String(ai.outcome || ""))) {
      host
        .querySelectorAll(":scope > .ai-review-card")
        .forEach((el) => el.remove());
    } else {
      const html = aiReviewCardHtml(ai);
      // Direct child of the review section. Never replace the compact card
      // inside #review-panel (that clobber race can desync challenge UI).
      const existing = host.querySelector<HTMLElement>(":scope > .ai-review-card");
      if (existing) existing.outerHTML = html;
      else {
        const title = host.querySelector(".proposal-block-title");
        if (title) title.insertAdjacentHTML("afterend", html);
        else host.insertAdjacentHTML("afterbegin", html);
      }
    }
  }
  let panel = host.querySelector<HTMLElement>("#review-panel");
  if (wantPanel && !panel) {
    const after =
      host.querySelector(":scope > .ai-review-card") ||
      host.querySelector(".proposal-block-title");
    if (after) after.insertAdjacentHTML("afterend", reviewPanelHtml(proposal.id));
    else host.insertAdjacentHTML("beforeend", reviewPanelHtml(proposal.id));
    panel = host.querySelector<HTMLElement>("#review-panel");
  }
  const claimCtx = {
    state: status.state ?? null,
    status: status.status ?? proposal.status ?? null,
    donorReviewStatus: donor,
    listingStatus: proposal.status ?? null,
  };
  if (wantPanel && panel) {
    await bindReviewPanel(host, {
      proposalId: proposal.id,
      user,
      isFulfiller: sessionIsClaimStatusFulfiller(user, status),
      claimCtx,
    });
  } else if (st === "in_review" && donor === "window_open") {
    // Flag may have just painted for window_open while a closed ballot still
    // sits in the main column (or is fetchable). Closed summary wins only when
    // the claim/listing is actually closed — not while still in_review+flagged.
    try {
      const { fetchOpenReviewDecision } = await import("./reviewers");
      const decision = await fetchOpenReviewDecision(proposal.id);
      if (decision) suppressFlagForClosedBallot(root, decision, claimCtx);
    } catch {
      /* ignore */
    }
  }
  revealReviewHost(host);
}

export async function bindBuilderPanel(
  root: ParentNode,
  opts: {
    proposal: Proposal;
    balance?: number;
    user: AuthUser | null;
    watching: boolean;
    initialStatus?: ClaimStatus | null;
  },
): Promise<void> {
  const panel = root.querySelector("#builder");
  if (!panel) return;
  // Catalog row as painted. Read before the claim view merges its status into
  // opts.proposal: a voided/settled catalog row never gets its escrow row back.
  const catalogEscrowHidden = isCatalogEscrowHidden(opts.proposal);
  const body = panel.querySelector<HTMLElement>("#builder-body");
  const msg = panel.querySelector<HTMLElement>("#builder-msg");
  const watchBtn = panel.querySelector<HTMLButtonElement>("#builder-watch");
  // Catalog status as painted (declined, voided, refunding, unknown, …), read
  // before the claim view merges its status into opts.proposal: no escrow row,
  // no Donate, and the next card is built from this status, not the claim view's.
  const catalogStatus = opts.proposal.status;
  const closedToFunds = isClosedToFundsStatus(catalogStatus);
  const modal = panel.querySelector<HTMLElement>("#builder-claim-modal");
  const payoutInput = panel.querySelector<HTMLInputElement>("#claim-payout");
  const noteInput = panel.querySelector<HTMLInputElement>("#claim-note");
  const bondSlot = panel.querySelector<HTMLElement>("#claim-bond-slot");
  const finalize = panel.querySelector<HTMLElement>("#claim-finalize");
  const claimConfirm = panel.querySelector<HTMLButtonElement>("#claim-confirm");
  // The page's hero updater (proposal-page onBalanceUpdate), carried over from
  // the page's own Donate context for this proposal so the Donate watcher can
  // still reach the hero once this panel replaces the context. Never taken
  // from another proposal's context.
  const pageBalanceUpdate = (() => {
    const prev = getDonateChromeContext();
    if (!prev) return undefined;
    const sameProposal =
      prev.panelOpts.proposalPath === opts.proposal.path ||
      (Boolean(opts.proposal.id) && prev.panelOpts.proposalId === opts.proposal.id);
    return sameProposal ? prev.panelOpts.onBalanceUpdate : undefined;
  })();

  // Register Donate click context before any await so first-paint Donate works.
  let seededStatus = opts.initialStatus ?? null;
  let claimStatusPromise: Promise<Awaited<ReturnType<typeof fetchClaimStatus>>> | null =
    seededStatus
      ? Promise.resolve(seededStatus)
      : fetchClaimStatus(opts.proposal.path, opts.proposal.id);
  {
    const earlyOpts = {
      address: proposalReceiveAddress(opts.proposal),
      direct: listingPaysBuilder(opts.proposal),
      proposalId: opts.proposal.id,
      proposalPath: opts.proposal.path,
      proposalTitle: opts.proposal.title,
      signedIn: Boolean(opts.user),
      initialBalance: opts.balance ?? opts.proposal.balance_sats ?? null,
      escrowShared: isSharedEscrow(opts.proposal),
      claimFloorSats: CLAIM_FLOOR_SATS,
      targetSats: opts.proposal.target_sats,
      onBalanceUpdate: pageBalanceUpdate,
      creditPrefs: opts.user?.funder_credit
        ? {
            public_credit: opts.user.funder_credit.public_credit !== false,
            anonymous: opts.user.funder_credit.public_credit === false,
            show_amount: Boolean(opts.user.funder_credit.show_amount),
          }
        : null,
    };
    const prevEarlyCtx = getDonateChromeContext();
    setDonateChromeContext({
      root,
      proposal: opts.proposal,
      panelOpts: earlyOpts,
      claimStatusPromise,
      wantsDonateOpen: prevEarlyCtx?.wantsDonateOpen,
      wantsLnRail: prevEarlyCtx?.wantsLnRail,
      fundsClosed: closedToFunds,
      catalogEscrowHidden,
    });
    bindDonateModal(document);
  }

  const requireLogin = (reason: string) => {
    if (msg) {
      msg.hidden = false;
      msg.className = "builder-msg";
      msg.innerHTML = loginChoicesHtml(reason);
    }
  };

  watchBtn?.addEventListener("click", async () => {
    if (!opts.user) {
      requireLogin("Sign in to watch this project.");
      return;
    }
    try {
      const watching = watchBtn.dataset.watching === "1";
      if (watching) {
        await removeWatch(opts.proposal.path);
        setWatchBtn(watchBtn, false);
        setMsg(msg, null);
      } else {
        await addWatch(opts.proposal.path);
        setWatchBtn(watchBtn, true);
        setMsg(msg, null);
      }
    } catch (e) {
      if ((e as Error).message === "login_required") {
        requireLogin("Sign in to watch this project.");
      } else setMsg(msg, (e as Error).message, "error");
    }
  });

  const bindDeliverable = (refresh?: () => Promise<void>) => {
    panel
      .querySelector("#builder-deliverable")
      ?.addEventListener("click", () => {
        const form = panel.querySelector<HTMLElement>("#deliverable-form");
        if (form) form.hidden = !form.hidden;
      });
    panel.querySelector("#deliv-submit")?.addEventListener("click", async () => {
      const url = (
        panel.querySelector("#deliv-url") as HTMLInputElement | null
      )?.value.trim();
      const description = (
        panel.querySelector("#deliv-desc") as HTMLTextAreaElement | null
      )?.value.trim();
      const hash = (
        panel.querySelector("#deliv-hash") as HTMLInputElement | null
      )?.value.trim();
      if (!url || !description) {
        setMsg(msg, "URL and description required.", "error");
        return;
      }
      setMsg(msg, "Submitting…");
      const delivBtn = panel.querySelector<HTMLButtonElement>("#deliv-submit");
      try {
        const result = delivBtn
          ? await runBusy(
              delivBtn,
              () =>
                submitDeliverable({
                  proposal_path: opts.proposal.path,
                  deliverable_url: url,
                  description,
                  artifact_hash: hash || undefined,
                }),
              { busyLabel: "Submitting…" },
            )
          : await submitDeliverable({
              proposal_path: opts.proposal.path,
              deliverable_url: url,
              description,
              artifact_hash: hash || undefined,
            });
        if (!result) return;
        const next =
          result.decision_id
            ? "Reviewer ballot opened."
            : "Submitted. The proposer can mark this done.";
        setMsg(msg, next, "success");
        const slot = panel.querySelector<HTMLElement>("#ai-review-slot");
        if (slot && result.ai_review) {
          const { aiReviewCardHtml } = await import("./review-panel");
          slot.hidden = false;
          slot.innerHTML = aiReviewCardHtml(result.ai_review);
        }
        if (refresh) await refresh();
      } catch (e) {
        if ((e as Error).message === "login_required") {
          requireLogin("Sign in to submit a deliverable.");
        } else setMsg(msg, (e as Error).message, "error");
      }
    });
  };

  const bindPayoutCard = async (asFulfiller = false) => {
    const slot = panel.querySelector<HTMLElement>("#payout-status-slot");
    if (!slot || !opts.proposal.id || !opts.user) return;
    const proposerMatch = userMatchesProposer(
      opts.user,
      opts.proposal.proposer,
      opts.proposal.proposer_type,
    );
    if (!proposerMatch && !asFulfiller) return;
    try {
      const payout = await fetchPayoutStatus(opts.proposal.id);
      if (!payout) {
        slot.hidden = true;
        slot.innerHTML = "";
        return;
      }
      slot.innerHTML = payoutStatusCardHtml(payout);
      slot.hidden = false;
    } catch (e) {
      if ((e as Error).message === "login_required") return;
      slot.hidden = true;
    }
  };

  const isDirect =
    String(opts.proposal.proposal_type || "bounty").toLowerCase() === "direct";
  if (isDirect) {
    const slot = panel.querySelector<HTMLElement>("#direct-deliverable-slot");
    const bal = opts.balance ?? opts.proposal.balance_sats ?? 0;
    const floorMet = bal >= CLAIM_FLOOR_SATS;
    const status = String(opts.proposal.status || "");
    const canSubmit = ["listed", "funding", "claimable", "in_review"].includes(
      status,
    );
    const isProposer = userMatchesProposer(
      opts.user,
      opts.proposal.proposer,
      opts.proposal.proposer_type,
    );
    if (slot) {
      if (!floorMet || !canSubmit || !opts.user || !isProposer) {
        slot.innerHTML = "";
      } else {
        const form = deliverableFormHtml().replace(
          'class="deliverable-form"',
          'class="deliverable-form" hidden',
        );
        slot.innerHTML = panel.querySelector("#builder-deliverable")
          ? form
          : `<button type="button" class="btn" id="builder-deliverable">Submit deliverable</button>${form}`;
        bindDeliverable();
      }
    }
    void bindPayoutCard();
    return;
  }

  let params: ClaimParams = {
    claim_bond_sats:
      listingPaysBuilder(opts.proposal) ? 0 : CLAIM_BOND_SATS,
    max_active_claims: 1,
    reclaim_cooldown_days: 30,
    checkpoint_day: 45,
    checkpoint_grace_days: 7,
    fee_address: null,
  };
  const directListing = listingPaysBuilder(opts.proposal);
  try {
    const fetched = await fetchClaimParams();
    params = directListing ? { ...fetched, claim_bond_sats: 0 } : fetched;
  } catch {
    /* defaults */
  }
  // Prefer session-scoped claim_bond_sats from /claims (abuse escalation).
  try {
    const st = await (claimStatusPromise ?? fetchClaimStatus(opts.proposal.path, opts.proposal.id));
    if (st && typeof st.claim_bond_sats === "number" && st.claim_bond_sats > 0) {
      params = { ...params, claim_bond_sats: st.claim_bond_sats };
    }
  } catch {
    /* keep params */
  }

  let feePay: FeePayBinding | null = null;
  type ClaimWizardStep = "who" | "refund" | "bond" | "submit";
  let claimStep: ClaimWizardStep = "who";
  const stepWho = panel.querySelector<HTMLElement>("#claim-step-who");
  const stepRefund = panel.querySelector<HTMLElement>("#claim-step-refund");
  const stepLabel = panel.querySelector<HTMLElement>("#claim-modal-step");
  const claimNext = panel.querySelector<HTMLButtonElement>("#claim-next");
  const claimBack = panel.querySelector<HTMLButtonElement>("#claim-back");
  const payoutAck = panel.querySelector<HTMLInputElement>("#claim-payout-ack");

  const syncClaimFeeStep = (step: "pay" | "txid") => {
    if (claimStep !== "bond" && claimStep !== "submit") return;
    if (step === "txid") {
      claimStep = "submit";
      void showClaimStep("submit");
    }
  };

  const mountClaimFeePay = async () => {
    if (!bondSlot) return;
    feePay?.stop();
    feePay = null;
    // Prefer claims status / pay-intent amount (abuse may escalate above base).
    const bondSats =
      typeof params.claim_bond_sats === "number" && params.claim_bond_sats > 0
        ? params.claim_bond_sats
        : CLAIM_BOND_SATS;
    bondSlot.innerHTML = `<p class="muted">Issuing your bond address…</p>`;
    try {
      const intent = await fetchPayIntent("claim_bond", opts.proposal.id);
      const feeAddr = intent.address.trim();
      if (!feeAddr || !escrowAddressMatchesNetwork(feeAddr)) {
        bondSlot.innerHTML =
          `<p class="builder-status error">Bond fee address unavailable or wrong network — refresh and try again.</p>`;
        return;
      }
      bondSlot.innerHTML = feePayHtml({
        id: "claim-bond",
        amountSats: intent.required_sats || bondSats,
        address: feeAddr,
        kind: "bond",
        assigned: true,
        note:
          intent.mode === "unique"
            ? "Pay on-chain to this bond address (not your payout). Bond refunds to the destination from the previous step · forfeited on expiry or abandoned checkpoint"
            : "Pay on-chain to your assigned bond address (not your payout). Bond refunds to the destination from the previous step · forfeited on expiry or abandoned checkpoint",
      });
      feePay = await bindFeePay(panel, "claim-bond", {
        onStep: syncClaimFeeStep,
      });
      feePay?.setStep("pay");
    } catch (err) {
      const text =
        err instanceof Error ? err.message : "Could not issue a bond address";
      bondSlot.innerHTML = `<p class="builder-status error">${escapeHtml(text)}</p><button type="button" class="btn ghost" id="claim-bond-retry">Try again</button>`;
      bondSlot
        .querySelector("#claim-bond-retry")
        ?.addEventListener("click", () => {
          void mountClaimFeePay();
        });
    }
  };

  const selectedPayoutRail = (): PayoutRail => "onchain";

  const syncPayoutRailUi = () => {
    const rail = selectedPayoutRail();
    panel
      .querySelectorAll<HTMLLabelElement>(".claim-refund-rail-card")
      .forEach((card) => {
        const input = card.querySelector<HTMLInputElement>(
          'input[name="claim_payout_rail"]',
        );
        card.classList.toggle("is-active", Boolean(input?.checked));
      });
    if (payoutInput) {
      payoutInput.placeholder =
        rail === "lightning"
          ? "you@wallet.com or lnurl1…"
          : `${addressHrp()}…`;
      payoutInput.setAttribute(
        "aria-invalid",
        payoutInput.value.trim() &&
          !payoutLooksValid(payoutInput.value, rail)
          ? "true"
          : "false",
      );
    }
    const payoutLabel = panel.querySelector("#claim-payout-label");
    const destHint = panel.querySelector("#claim-payout-desc");
    if (payoutLabel) {
      payoutLabel.textContent =
        rail === "lightning" ? "Lightning Address or LNURL" : "On-chain address";
    }
    if (destHint) {
      destHint.textContent =
        rail === "lightning"
          ? "Use a Lightning Address or lnurl1… you control."
          : `Use a wallet you control on ${networkLabel()}.`;
    }
    const ackLabel = panel.querySelector("#claim-payout-ack-label");
    if (ackLabel) {
      const paysBuilder = listingPaysBuilder(opts.proposal);
      ackLabel.textContent =
        rail === "lightning"
          ? paysBuilder
            ? "I control this Lightning destination."
            : "I control this Lightning destination and can receive the refund or payout."
          : paysBuilder
            ? `I control this on-chain address and can receive on ${networkLabel()}.`
            : "I control this destination and can receive the refund or payout.";
    }
  };

  const showClaimStep = async (step: ClaimWizardStep) => {
    claimStep = step;
    const bondOff = params.claim_bond_sats === 0;
    if (stepWho) stepWho.hidden = step !== "who";
    if (stepRefund) stepRefund.hidden = step !== "refund";
    if (bondSlot) bondSlot.hidden = bondOff || (step !== "bond" && step !== "submit");
    if (finalize) finalize.hidden = step !== "submit";
    if (claimConfirm) claimConfirm.hidden = step !== "submit";
    if (claimNext) {
      claimNext.hidden = step === "submit";
      claimNext.textContent =
        step === "bond" ? "I paid — enter txid" : "Continue";
    }
    if (claimBack) claimBack.hidden = step === "who";
    if (stepLabel) {
      const labels: Record<ClaimWizardStep, string> = bondOff
        ? {
            who: "Step 1 of 3 — Who",
            refund: "Step 2 of 3 — Where you get paid",
            bond: "Step 2 of 3 — Where you get paid",
            submit: "Step 3 of 3 — Submit",
          }
        : {
            who: "Step 1 of 4 — Who",
            refund: "Step 2 of 4 — Refund readiness",
            bond: "Step 3 of 4 — Pay bond",
            submit: "Step 4 of 4 — Submit",
          };
      stepLabel.textContent = labels[step];
    }
    const awareness = panel.querySelector("#claim-modal-awareness");
    if (awareness && step === "refund") {
      awareness.textContent = bondOff
        ? "Set where donors pay you if you are awarded."
        : "Set where your bond comes back — and where you get paid if you finish.";
    } else if (awareness && step === "who") {
      awareness.textContent = bondOff
        ? "Review current applicants before you apply."
        : "Review current applicants before paying the bond.";
    } else if (awareness && step === "bond") {
      awareness.textContent =
        "Pay the claim bond on-chain. Refunds go to the destination from the previous step.";
    } else if (awareness && step === "submit") {
      awareness.textContent = bondOff
        ? "Submit your application."
        : "Confirm the bond txid and submit your application.";
    }
    const payoutHint = panel.querySelector("#claim-payout-hint");
    if (step === "refund" && payoutHint) {
      const orgApply =
        (
          panel.querySelector(
            'input[name="claimer_type"]:checked',
          ) as HTMLInputElement | null
        )?.value === "org";
      payoutHint.textContent = orgApply
        ? "Saved on this org application (not your personal Account payout)."
        : bondOff
          ? "Donors pay your Lightning Address if you are awarded."
          : "Claim bond refund and, if you finish, the monthly escrow payout. Not the fee/bond pay address.";
      syncPayoutRailUi();
    }
    if (!bondOff && (step === "bond" || step === "submit")) {
      if (!bondSlot?.querySelector("#claim-bond")) {
        await mountClaimFeePay();
      }
    }
  };

  if (
    payoutInput &&
    opts.user?.payout_address &&
    !isLightningPayoutDestination(opts.user.payout_address)
  ) {
    payoutInput.value = opts.user.payout_address;
  }
  await showClaimStep("who");

  const syncHeroClaimChip = (apps: ClaimApplicationsResponse | null) => {
    const html = apps
      ? claimModeHeroChipHtml({
          ...opts.proposal,
          claim_mode: apps.claim_mode,
          claim_phase: apps.phase,
          claim_window_ends_at: apps.window_ends_at,
          claim_decision_ends_at: apps.decision_ends_at,
          claim_apps_total: apps.summary.total,
          claim_apps_bonded: apps.summary.bonded,
        })
      : claimModeHeroChipHtml(opts.proposal);
    const existing = document.querySelector("#proposal-claim-mode-chip");
    if (!html) {
      if (existing) {
        const prev = existing.previousElementSibling;
        if (prev?.classList.contains("proposal-meta-sep")) prev.remove();
        existing.remove();
      }
      return;
    }
    if (existing) {
      existing.outerHTML = html;
      return;
    }
    const meta = document.querySelector(".proposal-meta-line");
    if (!meta) return;
    const sep = `<span class="proposal-meta-sep" aria-hidden="true">·</span>`;
    const typeChip = [...meta.querySelectorAll(".proposal-meta-chip")].find(
      (el) => !el.classList.contains("proposal-tag"),
    );
    if (typeChip) {
      typeChip.insertAdjacentHTML("afterend", `${sep}${html}`);
    } else {
      meta.insertAdjacentHTML("beforeend", `${sep}${html}`);
    }
  };

  const bindApplicantActions = (apps: ClaimApplicationsResponse) => {
    panel.querySelectorAll<HTMLButtonElement>("[data-accept-app]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.acceptApp;
        if (!id) return;
        const app = apps.applications.find((a) => a.id === id);
        const login = app?.claimer_login || "this applicant";
        const ok = await confirmAction({
          title: listingPaysBuilder(opts.proposal)
            ? "Award this builder?"
            : "Award claim?",
          body:
            listingPaysBuilder(opts.proposal)
              ? `Award @${login}? Other applicants are closed. This cannot be undone from the UI.`
              : `Award @${login}? Their bond stays locked until completion; other bonded applicants become refundable. This cannot be undone from the UI.`,
          confirmLabel: "Award",
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await acceptClaimApplication({
            proposal_path: opts.proposal.path,
            application_id: id,
          });
          setMsg(msg, "Awarded.", "success");
          await refreshStatus();
        } catch (e) {
          setMsg(msg, (e as Error).message, "error");
          btn.disabled = false;
        }
      });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-reject-app]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.rejectApp;
        if (!id) return;
        const app = apps.applications.find((a) => a.id === id);
        const login = app?.claimer_login || "this applicant";
        const directListing = listingPaysBuilder(opts.proposal);
        const ok = await confirmAction({
          title: "Reject applicant?",
          body: directListing
            ? `Reject @${login}? This cannot be undone from the UI.`
            : `Reject @${login}? Their bond becomes refundable. This cannot be undone from the UI.`,
          confirmLabel: "Reject",
          danger: true,
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await rejectClaimApplication({
            proposal_path: opts.proposal.path,
            application_id: id,
          });
          setMsg(
            msg,
            directListing
              ? "Applicant rejected."
              : `Applicant rejected; bond refundable under ${fundsAccountLinkHtml()}.`,
            "success",
            directListing ? undefined : { html: true },
          );
          await refreshStatus();
        } catch (e) {
          setMsg(msg, (e as Error).message, "error");
          btn.disabled = false;
        }
      });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-withdraw-app]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.withdrawApp;
        if (!id) return;
        const directListing = listingPaysBuilder(opts.proposal);
        const ok = await confirmAction({
          title: "Withdraw application?",
          body: directListing
            ? "Withdraw your application? This cannot be undone from the UI."
            : "Your bond becomes refundable to the address you set at apply.",
          confirmLabel: "Withdraw",
          danger: true,
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await withdrawClaimApplication({
            proposal_path: opts.proposal.path,
            application_id: id,
          });
          const proposalId = opts.proposal.id?.trim() || "";
          let needsAddr = false;
          try {
            const bondsRes = await authFetch(`${WORKERS_API}/claims/bonds/mine`);
            if (bondsRes.ok) {
              const data = (await bondsRes.json()) as {
                bonds?: { proposal_id: string; needs_refund_address?: boolean }[];
              };
              needsAddr = Boolean(
                proposalId &&
                  data.bonds?.find((b) => b.proposal_id === proposalId)
                    ?.needs_refund_address,
              );
            }
          } catch {
            /* ignore */
          }
          if (needsAddr && proposalId) {
            const addr = await promptText({
              title: "Bond refund destination",
              body: "Needed before your bond can be returned. Cancel leaves it under Account → Funds.",
              defaultValue: opts.user?.payout_address || "",
              placeholder: lightningUiAllowed()
                ? "bc1… / tb1… or you@host"
                : `${addressHrp()}…`,
              confirmLabel: "Save",
              validate: (v) =>
                payoutLooksValid(v)
                  ? null
                  : lightningUiAllowed()
                    ? "Enter a network bech32 address or Lightning Address."
                    : `Enter a valid ${addressHrp()}… address.`,
            });
            if (addr) {
              const put = await authFetch(
                `${WORKERS_API}/claims/bonds/${encodeURIComponent(proposalId)}/refund-address`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ refund_address: addr }),
                },
              );
              const putBody = (await put.json().catch(() => ({}))) as {
                error?: string;
                package_error?: boolean;
                note?: string;
              };
              if (!put.ok && !putBody.package_error) {
                setMsg(
                  msg,
                  putBody.error ||
                    `Withdrawn, but refund address failed — set it under ${fundsAccountLinkHtml()}.`,
                  "error",
                  { html: true },
                );
                await refreshStatus();
                return;
              }
              if (putBody.package_error) {
                setMsg(
                  msg,
                  putBody.note ||
                    `Withdrawn and address saved, but payout setup failed — retry under ${fundsAccountLinkHtml()}.`,
                  "error",
                  { html: true },
                );
                await refreshStatus();
                return;
              }
            } else {
              setMsg(
                msg,
                `Withdrawn — set your refund address under ${fundsAccountLinkHtml()} before it can be returned.`,
                "success",
                { html: true },
              );
              await refreshStatus();
              return;
            }
          }
          setMsg(
            msg,
            listingPaysBuilder(opts.proposal)
              ? "Application withdrawn."
              : `Application withdrawn; bond refundable — track it under ${fundsAccountLinkHtml()}.`,
            "success",
            listingPaysBuilder(opts.proposal) ? undefined : { html: true },
          );
          await refreshStatus();
        } catch (e) {
          if ((e as Error).message === "login_required") {
            requireLogin("Sign in to withdraw your application.");
          } else setMsg(msg, (e as Error).message, "error");
          btn.disabled = false;
        }
      });
    });
  };

  const inviteGithub = async (login: string) => {
    try {
      await inviteClaimCollaborator({
        proposal_path: opts.proposal.path,
        github: login,
      });
      setMsg(msg, `Invited @${login} for credit.`, "success");
      await refreshStatus();
    } catch (e) {
      if ((e as Error).message === "login_required") {
        requireLogin("Sign in to invite collaborators.");
      } else setMsg(msg, (e as Error).message, "error");
    }
  };

  const bindCollaboratorUi = async (
    apps: ClaimApplicationsResponse,
    canInvite: boolean,
  ) => {
    const host = body?.querySelector("#claim-collab-host");
    if (!host) return;
    host.innerHTML = collaboratorsPanelHtml(apps, opts.user, canInvite);
    host.querySelector("#collab-accept")?.addEventListener("click", async () => {
      try {
        await acceptClaimCollaboratorInvite({
          proposal_path: opts.proposal.path,
        });
        setMsg(msg, "Collaborator credit accepted.", "success");
        await refreshStatus();
      } catch (e) {
        if ((e as Error).message === "login_required") {
          requireLogin("Sign in with GitHub to accept.");
        } else setMsg(msg, (e as Error).message, "error");
      }
    });
    if (!canInvite) return;
    const search = host.querySelector<HTMLInputElement>("#collab-search");
    const suggestions = host.querySelector<HTMLElement>("#collab-suggestions");
    const followingEl = host.querySelector<HTMLElement>("#collab-following");
    let searchTimer: ReturnType<typeof setTimeout> | null = null;
    const renderHits = (
      el: HTMLElement | null,
      users: { login: string; avatar_url?: string }[],
      empty: string,
    ) => {
      if (!el) return;
      if (!users.length) {
        el.innerHTML = empty
          ? `<p class="muted" style="font-size:0.8125rem">${escapeHtml(empty)}</p>`
          : "";
        return;
      }
      el.innerHTML = users
        .map(
          (u) =>
            `<button type="button" class="btn ghost claim-collab-hit" data-gh="${escapeHtml(u.login)}">@${escapeHtml(u.login)}</button>`,
        )
        .join(" ");
      el.querySelectorAll<HTMLButtonElement>("[data-gh]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const gh = btn.dataset.gh;
          if (gh) void inviteGithub(gh);
        });
      });
    };
    if (followingEl && opts.user?.github) {
      const following = await fetchGithubFollowing();
      renderHits(followingEl, following.slice(0, 12), "");
    }
    search?.addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        const q = search.value.trim();
        if (q.length < 2) {
          if (suggestions) suggestions.innerHTML = "";
          return;
        }
        const users = await searchGithubUsers(q);
        renderHits(suggestions, users, "No users found");
      }, 250);
    });
  };

  const refreshStatus = async () => {
    const seeded = seededStatus;
    seededStatus = null;
    const firstClaim = claimStatusPromise;
    claimStatusPromise = null;
    const [status, apps, reviewerMe] = await Promise.all([
      seeded
        ? Promise.resolve(seeded)
        : firstClaim
          ? firstClaim
          : fetchClaimStatus(opts.proposal.path, opts.proposal.id),
      fetchClaimApplications(opts.proposal.path, opts.proposal.id).catch(
        () => null,
      ),
      opts.user ? fetchReviewerMe().catch(() => null) : Promise.resolve(null),
    ]);
    // This claim check was started for opts.proposal. If another project is on
    // screen now, drop the result: it must never set the Donate context,
    // close, mount or fill the modal (or paint this detached page).
    if (!donateResultIsCurrent(opts.proposal)) return;
    const reviewerActive = Boolean(reviewerMe?.active);
    if (!status && body) {
      syncHeroClaimChip(apps);

      // Claim-view-first: fetch failed/503 → close modal, hide donate elements, show error
      closeDonateModalWhenBlocked();
      const donateSlotErr = root.querySelector<HTMLElement>(".proposal-donate-slot");
      const mobileCtaSlotErr = root.querySelector<HTMLElement>("#mobile-cta-slot");
      const onchainEscrowRow = root.querySelector<HTMLElement>("#onchain-escrow-row");
      if (donateSlotErr) {
        donateSlotErr.hidden = false;
        donateSlotErr.innerHTML = `<p class="muted donate-error">Donate unavailable right now. <button type="button" class="btn ghost donate-retry" id="donate-retry">Retry</button></p>`;
        donateSlotErr.querySelector("#donate-retry")?.addEventListener("click", () => {
          void refreshStatus();
        });
      }
      if (mobileCtaSlotErr) {
        mobileCtaSlotErr.hidden = true;
        mobileCtaSlotErr.innerHTML = "";
      }
      if (onchainEscrowRow) {
        onchainEscrowRow.remove();
      }

      const runtimeStatus = String(opts.proposal.status || "");
      // Catalog/runtime may already be in_review while /claims misses. Keep the
      // in_review next-action (never fall back to Still raising / Fund).
      if (
        runtimeStatus === "in_review" ||
        runtimeStatus === "claimed" ||
        runtimeStatus === "completed" ||
        runtimeStatus === "rejected"
      ) {
        const isProposer = userMatchesProposer(
          opts.user,
          opts.proposal.proposer,
          opts.proposal.proposer_type,
        );
        const action = resolveNextAction({
          proposal: opts.proposal,
          claim: null,
          apps,
          user: opts.user,
          reviewerActive,
          isProposer,
        });
        body.innerHTML = `${nextActionCardHtml(action)}
          <p class="builder-status muted">Claim status didn’t load — retry to refresh.</p>
          <button type="button" class="btn ghost" id="builder-status-retry">Retry</button>`;
      } else {
        body.innerHTML = `<p class="builder-status muted">Couldn’t load claim status.</p>
        <button type="button" class="btn ghost" id="builder-status-retry">Retry</button>`;
      }
      body
        .querySelector("#builder-status-retry")
        ?.addEventListener("click", () => {
          void refreshStatus();
        });
      return;
    }
    if (status && body) {
      if (!status.claimer_type && opts.proposal.claimer_type) {
        status.claimer_type = opts.proposal.claimer_type;
      }
      if (!status.claim_agent && opts.proposal.claim_agent) {
        status.claim_agent = opts.proposal.claim_agent;
      }
      const mergedProposal = applyClaimStatusToProposal(opts.proposal, status);
      Object.assign(opts.proposal, mergedProposal);
      const directListing = listingPaysBuilder(opts.proposal);
      const donatePanelOpts = {
        address: proposalReceiveAddress(opts.proposal),
        direct: directListing,
        proposalId: opts.proposal.id,
        proposalPath: opts.proposal.path,
        proposalTitle: opts.proposal.title,
        signedIn: Boolean(opts.user),
        initialBalance: opts.balance ?? opts.proposal.balance_sats ?? null,
        escrowShared: isSharedEscrow(opts.proposal),
        claimFloorSats: CLAIM_FLOOR_SATS,
        targetSats: opts.proposal.target_sats,
        onBalanceUpdate: pageBalanceUpdate,
        creditPrefs: opts.user?.funder_credit
          ? {
              public_credit: opts.user.funder_credit.public_credit !== false,
              anonymous: opts.user.funder_credit.public_credit === false,
              show_amount: Boolean(opts.user.funder_credit.show_amount),
            }
          : null,
      };
      const prevCtx = getDonateChromeContext();
      setDonateChromeContext({
        root,
        proposal: opts.proposal,
        panelOpts: donatePanelOpts,
        // Preserve claim status promise from earlier context for click-time re-checks,
        // or wrap the resolved status so subsequent ensureDonateModalMounted calls can use it.
        claimStatusPromise: status ? Promise.resolve(status) : prevCtx?.claimStatusPromise,
        // Preserve deep link flags from earlier context
        wantsDonateOpen: prevCtx?.wantsDonateOpen,
        wantsLnRail: prevCtx?.wantsLnRail,
        fundsClosed: closedToFunds,
        catalogEscrowHidden,
      });
      // Markdown may omit escrow; claim JSON often has it. Mount Donate modal now
      // so #donate-open / [data-open-donate] from next-action actually open it.
      // Claim-view-first: pass status so we can close modal if blocked.
      // A voided/settled catalog row (flag read at bind) never mounts the modal.
      if (!catalogEscrowHidden) {
        await mountDonateChromeWhenEscrowKnown(root, opts.proposal, donatePanelOpts, {
          claimStatus: status,
        });
      }
      if (!donateResultIsCurrent(opts.proposal)) return;
      // Prefer document scope: root may be stale after a concurrent SPA re-render,
      // while the visible stepper always lives under .proposal-page.
      const listingBallotChromeOwned = (): boolean => {
        const jump = document.querySelector<HTMLAnchorElement>("#review-side-link");
        if (jump?.dataset.ballotChrome === "1") return true;
        const pill = document.querySelector<HTMLElement>(
          ".proposal-hero-top .pill-status",
        );
        if (pill?.dataset.ballotChrome === "1") return true;
        const panel = document.querySelector<HTMLElement>("#review-panel");
        // ballotPrimaryLabel alone is enough — sync now stashes id with chrome,
        // but tolerate a partial stash so refreshStepper cannot leave hero on
        // lifecycle "In review" while the panel owns an open decision.
        return Boolean(
          panel?.dataset.ballotPrimaryLabel &&
            (panel.dataset.reviewDecisionId || panel.dataset.reviewDecisionKind),
        );
      };
      const refreshStepper = () => {
        const stepper =
          document.querySelector(".proposal-page .proposal-stepper") ||
          root.querySelector(".proposal-stepper");
        if (stepper) {
          stepper.outerHTML = proposalStepperHtml(mergedProposal);
        }
        const outcomeHost = document.querySelector("#proposal-outcome");
        const paysBuilder = listingPaysBuilder(mergedProposal);
        const outcomeHtml = projectOutcomeHtml(
          String(mergedProposal.status || ""),
          status.shipped_by,
          paysBuilder,
        );
        if (outcomeHost && outcomeHtml) outcomeHost.outerHTML = outcomeHtml;
        else if (outcomeHost && !outcomeHtml) outcomeHost.remove();
        else if (!outcomeHost && outcomeHtml) {
          document
            .querySelector(".proposal-hero-top")
            ?.insertAdjacentHTML("afterend", outcomeHtml);
        }
        // Ballot sync owns the hero pill once a decision has painted — do not
        // clobber "Time extension — open" / "Closed — …" with lifecycle "In review".
        if (listingBallotChromeOwned()) return;
        const pillHost = document.querySelector(".proposal-hero-top");
        if (pillHost) {
          const prev = pillHost.querySelector(".pill-status");
          const next = statusPillHtml(
            String(mergedProposal.status || ""),
            paysBuilder,
          );
          if (prev && next) prev.outerHTML = next;
          else if (prev && !next) prev.remove();
          else if (!prev && next) pillHost.insertAdjacentHTML("beforeend", next);
        }
      };
      refreshStepper();
      // When structure is confirmed, update funding bar with confirmed_balance_sats
      // so the display reflects actual funded amount (not potentially reduced escrow).
      const structuredState = status.psbt?.structured_state;
      if (
        (structuredState === "confirmed" || structuredState === "psbt_ready") &&
        typeof status.confirmed_balance_sats === "number"
      ) {
        updateProposalFundingBar(
          document,
          status.confirmed_balance_sats,
          status.claim_floor_sats ?? CLAIM_FLOOR_SATS,
          opts.proposal.target_sats,
          opts.proposal.milestones,
          {
            status: mergedProposal.status,
            claimer: mergedProposal.claimer,
            proposal_type: mergedProposal.proposal_type,
          },
          // Non-shared row only: a shared address's total never draws a meter.
          { recoverUnknown: balanceAddressFor(opts.proposal) != null },
        );
      }
      syncHeroClaimChip(apps);
      const isProposer = userMatchesProposer(
        opts.user,
        opts.proposal.proposer,
        opts.proposal.proposer_type,
      );
      const asFulfiller = sessionIsClaimStatusFulfiller(opts.user, status);
      void bindPayoutCard(asFulfiller);
      // Closed catalog status (declined, refunding, unknown, …): build the next
      // card from it, so a claim view saying listed/pooling can't bring back
      // "still raising" or Donate. resolveNextAction keeps its own precedence
      // (voided, settled, release-blocked first).
      const cardProposal = closedToFunds
        ? { ...opts.proposal, status: catalogStatus }
        : opts.proposal;
      renderClaimStatusBody(
        body,
        status,
        opts.user,
        cardProposal,
        isProposer,
        apps,
        reviewerActive,
      );
      // The next card is resolved from the merged claim-view status, so it can
      // carry a Donate button for a voided/settled catalog row. Strip it at once.
      if (catalogEscrowHidden) {
        body.querySelectorAll("[data-open-donate]").forEach((btn) => btn.remove());
      }
      await syncHybridReviewUi(root, opts.proposal, status, opts.user);
      if (!donateResultIsCurrent(opts.proposal)) return;
      const next = resolveNextAction({
        proposal: cardProposal,
        claim: status,
        apps,
        user: opts.user,
        reviewerActive,
        isProposer,
        isBuilder: asFulfiller,
      });
      const donateSlot = root.querySelector<HTMLElement>(".proposal-donate-slot");
      const mobileCtaSlot = root.querySelector<HTMLElement>("#mobile-cta-slot");
      const onchainPanel = root.querySelector<HTMLElement>(".proposal-onchain .onchain-panel");
      const catalogBlocked = isCatalogDonateBlocked(opts.proposal);
      const claimAllowed = isClaimViewDonateAllowed(status);
      const structured = String(claimStructuredState(status) || "");
      // catalogEscrowHidden (#58) and closedToFunds (#74) are both read from the
      // catalog row at bind time: a voided, settled or closed-status row stays
      // blocked even after the claim view merged its status.
      const donateAllowed =
        !closedToFunds && !catalogEscrowHidden && !catalogBlocked && claimAllowed;
      const sideDonateOk =
        donateAllowed &&
        next.button !== "donate" &&
        (isFundableStatus(String(opts.proposal.status || "")) ||
          structured === "awaiting_funds");

      // Claim-view-first: when blocked, close modal and remove escrow elements
      if (!donateAllowed) {
        closeDonateModalWhenBlocked();
        const onchainEscrowRow = root.querySelector<HTMLElement>("#onchain-escrow-row");
        // workers#51 funds-closed row with no Donate slot (e.g. refunding): say
        // why in the address row's place instead of leaving it blank.
        const escrowClosedReason = donateSlot
          ? null
          : donateClosedReason(String(opts.proposal.status || ""), status, opts.proposal.structured_state ?? null);
        if (
          onchainEscrowRow &&
          escrowClosedReason &&
          !root.querySelector("#onchain-escrow-closed-note")
        ) {
          onchainEscrowRow.insertAdjacentHTML("beforebegin", escrowClosedNoteHtml(escrowClosedReason));
        }
        if (onchainEscrowRow) onchainEscrowRow.remove();
      } else {
        root.querySelector("#onchain-escrow-closed-note")?.remove();
      }

      if (donateSlot) {
        const loadingEl = donateSlot.querySelector("#donate-loading");
        const errorEl = donateSlot.querySelector("#donate-error");
        if (loadingEl) loadingEl.remove();
        if (errorEl) errorEl.remove();

        if (!donateAllowed) {
          // workers#51 funds-closed row: short reason note, not a blank slot.
          const closedReason = donateClosedReason(String(opts.proposal.status || ""), status, opts.proposal.structured_state ?? null);
          donateSlot.hidden = !closedReason;
          donateSlot.innerHTML = closedReason ? donateClosedNoteHtml(closedReason) : "";
        } else if (next.button === "donate") {
          donateSlot.hidden = true;
          donateSlot.innerHTML = "";
        } else if (sideDonateOk) {
          donateSlot.hidden = false;
          if (!donateSlot.querySelector("[data-open-donate]")) {
            donateSlot.innerHTML = donateTriggerHtml();
          }
        } else {
          donateSlot.hidden = true;
          donateSlot.innerHTML = "";
        }
      }

      if (mobileCtaSlot && donateAllowed) {
        mobileCtaSlot.hidden = false;
        mobileCtaSlot.innerHTML = donateMobileCtaHtml();
      } else if (mobileCtaSlot) {
        mobileCtaSlot.hidden = true;
        mobileCtaSlot.innerHTML = "";
      }

      // ?donate and ?rail=lightning deep links: open modal now that claim check passed
      // and sidebar/mobile donate slots are filled.
      const chromeCtx = getDonateChromeContext();
      if (donateAllowed && chromeCtx?.wantsDonateOpen) {
        // Clear the flag so we don't re-open on subsequent refreshes
        setDonateChromeContext({ ...chromeCtx, wantsDonateOpen: false });
        // Find donate button from any location (next-card, sidebar slot, or mobile slot)
        const donateBtn = document.querySelector<HTMLButtonElement>("[data-open-donate]");
        if (donateBtn) {
          donateBtn.click();
        }
      }

      // Re-insert the row only for a real string address on this network.
      const rowAddr = proposalReceiveAddress(opts.proposal);
      if (onchainPanel && donateAllowed && rowAddr && escrowAddressMatchesNetwork(rowAddr)) {
        if (!onchainPanel.querySelector("#onchain-escrow-row")) {
          onchainPanel.insertAdjacentHTML(
            "afterbegin",
            onChainEscrowRowHtml(
              rowAddr,
              listingPaysBuilder(opts.proposal) ? "Pay the builder" : undefined,
              listingPaysBuilder(opts.proposal) ? "Copied." : undefined,
            ),
          );
        }
      }
      body.querySelector("#next-rebuttal")?.addEventListener("click", () => {
        document.querySelector<HTMLElement>("#rebuttal-text")?.focus();
      });
      body.querySelector("#next-register")?.addEventListener("click", () => {
        document.querySelector<HTMLElement>("#refund-address")?.focus();
      });
      if (opts.proposal.id) {
        await bindWorkboardSettings(
          body,
          opts.proposal.id,
          isProposer,
          status.state,
        );
      }
      const host = body.querySelector("#claim-apps-host");
      if (host && apps && status.state === "open") {
        host.innerHTML = applicationsPanelHtml(apps, {
          bond: !listingPaysBuilder(opts.proposal),
        });
        bindApplicantActions(apps);
      }
      void hydrateAvatarSlots(body);
      const claimBtn = body.querySelector<HTMLButtonElement>("#builder-claim");
      if (claimBtn) {
        // Donate gates (accepting_funds:false) must not hide Apply. A funded
        // bounty that stopped taking coins can still be claimed. Hide only
        // when this person already applied, claims are closed, or the
        // structure itself is voided / unreadable / unknown.
        const structureDead =
          isStructuredTerminalOrUnknown(opts.proposal.structured_state ?? null) ||
          isStructuredTerminalOrUnknown(status.psbt?.structured_state ?? null);
        const claimsClosed =
          status.accepting_claims === false && status.bounty_settled !== true;
        if (apps?.mine_application_id || structureDead || claimsClosed) {
          claimBtn.hidden = true;
        }
      }
      if (apps?.award_reason) {
        const reasonEl = body.querySelector<HTMLElement>("#claim-award-reason");
        if (reasonEl) {
          const bond = !listingPaysBuilder(opts.proposal);
          const label =
            apps.award_reason === "proposer_accept"
              ? "Selected by proposer"
              : apps.award_reason === "auto_earliest_bonded"
                ? bond
                  ? "Auto-awarded (earliest bond)"
                  : "Auto-awarded (earliest applicant)"
                : apps.award_reason === "first_bonded"
                  ? bond
                    ? "First bonded"
                    : "First to apply"
                  : apps.award_reason;
          reasonEl.hidden = false;
          reasonEl.textContent = label;
        }
      }
      if (apps && (status.state === "claimed" || status.state === "in_review")) {
        const isYou = sessionIsClaimStatusFulfiller(opts.user, status);
        await bindCollaboratorUi(apps, isYou);
      }
      const awareness = panel.querySelector("#claim-modal-awareness");
      // Don't clobber step-specific copy after the wizard has advanced.
      if (awareness && apps && claimStep === "who") {
        const phaseBit =
          apps.phase === "grace" && apps.decision_ends_at
            ? ` · auto-award ${relativeTimeLeft(apps.decision_ends_at)}`
            : apps.window_ends_at && apps.summary.bonded > 0
              ? ` · ${relativeTimeLeft(apps.window_ends_at)} in window`
              : "";
        const bond = !listingPaysBuilder(opts.proposal);
        awareness.textContent = bond
          ? `Mode: ${
              apps.claim_mode === "first_bonded" ? "first bonded wins" : "proposer picks"
            } · ${apps.summary.bonded} bonded${phaseBit}. Continue?`
          : `Mode: ${
              apps.claim_mode === "first_bonded" ? "first to apply wins" : "proposer picks"
            } · ${apps.summary.bonded} applied${phaseBit}. Continue?`;
      }
      // Re-apply after awaits — a concurrent navigate can replace #app mid-flight;
      // document-scoped refresh still hits the visible stepper.
      refreshStepper();
      // Late stepper refresh can race a just-painted decision; restore ballot
      // primary on header / meter / sidebar / next-card when panel owns one.
      if (listingBallotChromeOwned()) {
        const { reapplyListingBallotChrome } = await import("./review-panel");
        reapplyListingBallotChrome(document);
      }
      bindClaimButton();
      bindDeliverable(refreshStatus);
      bindCheckpoint();
      bindChallenge();
      bindDone(refreshStatus);
      bindFlag(refreshStatus);
      bindExtension();
    }
  };

  const tickDeadlines = () => {
    refreshRelDeadlines(panel);
    refreshClaimModeChips(document);
  };
  const deadlineTimer = window.setInterval(tickDeadlines, 60_000);
  const onTabVisible = () => {
    if (document.visibilityState !== "visible") return;
    tickDeadlines();
    // Avoid clobbering an open claim modal (re-render resets the panel body).
    if (modal && !modal.hidden) return;
    void refreshStatus();
  };
  document.addEventListener("visibilitychange", onTabVisible);
  window.addEventListener("focus", tickDeadlines);
  const stopLive = () => {
    window.clearInterval(deadlineTimer);
    document.removeEventListener("visibilitychange", onTabVisible);
    window.removeEventListener("focus", tickDeadlines);
  };
  // SPA navigations replace #app; clear timers when panel is gone.
  const detachObserver = new MutationObserver(() => {
    if (!document.contains(panel)) {
      stopLive();
      detachObserver.disconnect();
    }
  });
  detachObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  const modalMsg = () => panel.querySelector<HTMLElement>("#claim-modal-msg");

  const closeClaimModal = () => {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    window.removeEventListener("keydown", onClaimEscape);
    setMsg(modalMsg(), null);
    feePay?.stop();
    if (bondSlot) bondSlot.innerHTML = "";
    void showClaimStep("who");
    panel.querySelector<HTMLButtonElement>("#builder-claim")?.focus();
  };

  const onClaimEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape" && modal && !modal.hidden) closeClaimModal();
  };

  const openClaimModal = () => {
    if (!modal) return;
    modal.hidden = false;
    document.body.classList.add("modal-open");
    window.addEventListener("keydown", onClaimEscape);
    setMsg(modalMsg(), null);
    if (payoutAck) payoutAck.checked = false;
    void showClaimStep("who");
  };

  const bindClaimButton = () => {
    panel.querySelector<HTMLButtonElement>("#builder-claim")?.addEventListener(
      "click",
      () => {
        if (!opts.user) {
          requireLogin("Sign in to apply for this project.");
          return;
        }
        openClaimModal();
      },
    );
  };
  bindClaimButton();

  panel.querySelector("#claim-cancel")?.addEventListener("click", closeClaimModal);
  panel.querySelector("#claim-close")?.addEventListener("click", closeClaimModal);
  panel
    .querySelector("[data-close-claim]")
    ?.addEventListener("click", closeClaimModal);

  claimNext?.addEventListener("click", async () => {
    setMsg(modalMsg(), null);
    if (claimStep === "who") {
      const claimerType =
        (
          panel.querySelector(
            'input[name="claimer_type"]:checked',
          ) as HTMLInputElement | null
        )?.value === "org"
          ? "org"
          : "individual";
      const orgLogin =
        panel.querySelector<HTMLSelectElement>("#claim-org-login")?.value.trim() ||
        "";
      if (claimerType === "org" && !orgLogin) {
        setMsg(
          modalMsg(),
          "Select a linked GitHub org (or link one on Account).",
          "error",
        );
        return;
      }
      await showClaimStep("refund");
      payoutInput?.focus();
      return;
    }
    if (claimStep === "refund") {
      const payout = payoutInput?.value.trim() || "";
      const rail = selectedPayoutRail();
      if (isLightningPayoutDestination(payout)) {
        payoutInput?.setAttribute("aria-invalid", "true");
        setMsg(modalMsg(), BOUNTY_ONCHAIN_PAYOUT_ERROR, "error");
        payoutInput?.focus();
        return;
      }
      if (!payoutLooksValid(payout, rail)) {
        payoutInput?.setAttribute("aria-invalid", "true");
        setMsg(
          modalMsg(),
          `Enter a valid ${addressHrp()}… address for this network.`,
          "error",
        );
        payoutInput?.focus();
        return;
      }
      payoutInput?.setAttribute("aria-invalid", "false");
      if (!payoutAck?.checked) {
        setMsg(
          modalMsg(),
          params.claim_bond_sats === 0
          ? "Confirm you control this destination."
          : "Confirm you control this destination before paying the bond.",
          "error",
        );
        panel.querySelector<HTMLInputElement>("#claim-payout-ack")?.focus();
        return;
      }
      // Individual only — org awards keep payout on the application / org ledger.
      const orgApply =
        (
          panel.querySelector(
            'input[name="claimer_type"]:checked',
          ) as HTMLInputElement | null
        )?.value === "org";
      if (!orgApply) {
        try {
          await updateProfile({ payout_address: payout });
          if (opts.user) opts.user.payout_address = payout;
        } catch (e) {
          setMsg(modalMsg(), (e as Error).message, "error");
          return;
        }
      }
      await showClaimStep(params.claim_bond_sats === 0 ? "submit" : "bond");
      return;
    }
    if (claimStep === "bond") {
      feePay?.setStep("txid");
      await showClaimStep("submit");
      return;
    }
  });

  claimBack?.addEventListener("click", async () => {
    setMsg(modalMsg(), null);
    if (claimStep === "refund") await showClaimStep("who");
    else if (claimStep === "bond") {
      // Returning to refund readiness — require a fresh address ack.
      if (payoutAck) payoutAck.checked = false;
      await showClaimStep("refund");
    } else if (claimStep === "submit") {
      if (params.claim_bond_sats === 0) {
        if (payoutAck) payoutAck.checked = false;
        await showClaimStep("refund");
      } else {
        claimStep = "bond";
        await showClaimStep("bond");
        feePay?.setStep("txid");
      }
    }
  });

  const refreshPayToMessage = () => {
    const el = panel.querySelector("#claim-pay-to-message");
    if (!el) return;
    el.textContent = payToSignMessage(
      payoutInput?.value || "",
      opts.proposal.id || undefined,
    );
    const lnEl = panel.querySelector("#claim-ln-message");
    const lnAddr = panel.querySelector<HTMLInputElement>("#claim-ln-address")?.value || "";
    if (lnEl) {
      lnEl.textContent =
        lnAddr && opts.proposal.id
          ? lightningPaySignMessage(lnAddr, opts.proposal.id)
          : "Enter a Lightning Address. The message to sign includes this listing.";
    }
  };
  payoutInput?.addEventListener("input", () => {
    if (payoutAck) payoutAck.checked = false;
    refreshPayToMessage();
  });
  panel.querySelector("#claim-ln-address")?.addEventListener("input", () => {
    refreshPayToMessage();
  });
  refreshPayToMessage();

  panel.querySelectorAll<HTMLInputElement>('input[name="claim_payout_rail"]').forEach(
    (radio) => {
      radio.addEventListener("change", () => {
        if (payoutAck) payoutAck.checked = false;
        syncPayoutRailUi();
        void showClaimStep("refund");
      });
    },
  );

  panel.querySelector("#claim-confirm")?.addEventListener("click", async () => {
    if (!opts.user) {
      requireLogin("Sign in to apply for this project.");
      return;
    }
    const payout = payoutInput?.value.trim() || "";
    const paySig =
      panel.querySelector<HTMLTextAreaElement>("#claim-pay-to-signature")?.value.trim() ||
      "";
    const lnAddr =
      panel.querySelector<HTMLInputElement>("#claim-ln-address")?.value.trim() || "";
    const lnSig =
      panel.querySelector<HTMLTextAreaElement>("#claim-ln-signature")?.value.trim() || "";
    const bond = feePay?.getTxid() || "";
    if (
      isLightningPayoutDestination(payout) ||
      !payoutLooksValid(payout, selectedPayoutRail()) ||
      !payoutAck?.checked
    ) {
      await showClaimStep("refund");
      setMsg(
        modalMsg(),
        isLightningPayoutDestination(payout)
          ? BOUNTY_ONCHAIN_PAYOUT_ERROR
          : "Complete refund readiness before submitting.",
        "error",
      );
      return;
    }
    if (lightningAddressRequired() && (!lnAddr || !lnSig || !isLightningPayoutDestination(lnAddr))) {
      await showClaimStep("refund");
      setMsg(
        modalMsg(),
        "Enter a Lightning Address and the signature from the pay-to key.",
        "error",
      );
      return;
    }
    if ((lnAddr || lnSig) && (!lnAddr || !lnSig || !isLightningPayoutDestination(lnAddr))) {
      await showClaimStep("refund");
      setMsg(
        modalMsg(),
        "Enter a Lightning Address and the signature from the pay-to key, or leave both empty.",
        "error",
      );
      return;
    }
    if (listingPaysBuilder(opts.proposal) && !paySig) {
      await showClaimStep("refund");
      setMsg(
        modalMsg(),
        "Sign the pay-to message with that address and paste the signature.",
        "error",
      );
      return;
    }
    if (params.claim_bond_sats > 0 && (!bond || bond.length !== 64)) {
      await showClaimStep("bond");
      feePay?.setStep("txid");
      setMsg(modalMsg(), "Enter the 64-character claim bond txid.", "error");
      return;
    }
    const claimerType =
      (
        panel.querySelector(
          'input[name="claimer_type"]:checked',
        ) as HTMLInputElement | null
      )?.value === "org"
        ? ("org" as const)
        : ("individual" as const);
    const orgLogin =
      panel.querySelector<HTMLSelectElement>("#claim-org-login")?.value.trim() ||
      undefined;
    if (claimerType === "org" && !orgLogin) {
      setMsg(
        modalMsg(),
        "Select a linked GitHub org (or link one on Account).",
        "error",
      );
      return;
    }
    const tosAck = panel.querySelector<HTMLInputElement>("#claim-tos-ack")?.checked;
    if (!tosAck) {
      setMsg(modalMsg(), "Accept the Terms to apply.", "error");
      return;
    }
    setMsg(
      modalMsg(),
      params.claim_bond_sats === 0
        ? "Submitting application…"
        : "Submitting bonded application…",
    );
    const confirmBtn = panel.querySelector<HTMLButtonElement>("#claim-confirm");
    try {
      const result = confirmBtn
        ? await runBusy(
            confirmBtn,
            () =>
              submitClaim({
                proposal_path: opts.proposal.path,
                payout_address: payout,
                pay_to_signature: paySig || undefined,
                lightning_address: lnAddr || undefined,
                lightning_signature: lnSig || undefined,
                note: noteInput?.value.trim() || undefined,
                claim_bond_txid: bond.length === 64 ? bond : undefined,
                claimer_type: claimerType,
                org_login: claimerType === "org" ? orgLogin : undefined,
                tos_ack: true,
              }),
            {
              busyLabel: "Submitting…",
              stayBusyOnSuccess: true,
            },
          )
        : await submitClaim({
            proposal_path: opts.proposal.path,
            payout_address: payout,
            pay_to_signature: paySig || undefined,
            lightning_address: lnAddr || undefined,
            lightning_signature: lnSig || undefined,
            note: noteInput?.value.trim() || undefined,
            claim_bond_txid: bond.length === 64 ? bond : undefined,
            claimer_type: claimerType,
            org_login: claimerType === "org" ? orgLogin : undefined,
            tos_ack: true,
          });
      if (!result) return;
      closeClaimModal();
      setMsg(
        msg,
        result.unwound
          ? listingPaysBuilder(opts.proposal)
            ? "Someone else was awarded."
            : `Award race lost — your bond is refundable under ${fundsAccountLinkHtml()}.`
          : result.awarded
            ? "Awarded. Work window started."
            : listingPaysBuilder(opts.proposal)
              ? "Application in. Awaiting the proposer."
              : "Application bonded. Awaiting proposer / auto-award.",
        "success",
        result.unwound ? { html: true } : undefined,
      );
      await refreshStatus();
    } catch (e) {
      if ((e as Error).message === "login_required") {
        closeClaimModal();
        requireLogin("Sign in to apply for this project.");
      } else setMsg(modalMsg(), (e as Error).message, "error");
    }
  });

  const syncOrgSlot = () => {
    const org =
      (
        panel.querySelector(
          'input[name="claimer_type"]:checked',
        ) as HTMLInputElement | null
      )?.value === "org";
    const slot = panel.querySelector<HTMLElement>("#claim-org-slot");
    const select = panel.querySelector<HTMLSelectElement>("#claim-org-login");
    const hint = panel.querySelector<HTMLElement>("#claim-org-hint");
    const orgRadio = panel.querySelector<HTMLInputElement>("#claimer-type-org");
    const linked = freshLinkedOrgs(opts.user);
    if (orgRadio) {
      const canOrg = Boolean(opts.user?.id.startsWith("github:"));
      orgRadio.disabled = !canOrg;
      if (!canOrg && org) {
        const ind = panel.querySelector<HTMLInputElement>(
          'input[name="claimer_type"][value="individual"]',
        );
        if (ind) ind.checked = true;
      }
    }
    if (select) {
      const prev = select.value;
      select.innerHTML =
        `<option value="">Select a linked org…</option>` +
        linked
          .map(
            (o) =>
              `<option value="${escapeHtml(o.login)}"${
                o.login === prev ? " selected" : ""
              }>@${escapeHtml(o.login)}</option>`,
          )
          .join("");
    }
    const orgPreview = panel.querySelector<HTMLElement>("#claim-org-preview");
    if (orgPreview) {
      orgPreview.innerHTML = linked.length
        ? linked
            .map(
              (o) =>
                `<a class="claim-org-preview-item" href="${orgHref(o.login)}">${
                  o.avatar_url
                    ? avatarImgHtml(o.avatar_url, "avatar", 22)
                    : orgAvatarSlotHtml(o.login)
                }${escapeHtml(o.login)}</a>`,
            )
            .join("")
        : "";
      void hydrateAvatarSlots(orgPreview);
    }
    if (hint) {
      hint.innerHTML = linked.length
        ? `Using orgs linked on <a href="${href("/account", "", "#account-orgs")}">Account</a>.`
        : opts.user?.id.startsWith("github:")
          ? `No linked orgs. <a href="${href("/account", "", "#account-orgs")}">Link GitHub orgs</a> on Account first.`
          : `Org apply requires a GitHub session. <a href="${href("/account", "", "#account-orgs")}">Account</a>`;
    }
    if (slot) {
      const showOrg =
        (
          panel.querySelector(
            'input[name="claimer_type"]:checked',
          ) as HTMLInputElement | null
        )?.value === "org";
      slot.hidden = !showOrg;
    }
  };
  panel.querySelectorAll('input[name="claimer_type"]').forEach((el) => {
    el.addEventListener("change", syncOrgSlot);
  });
  syncOrgSlot();

  const bindCheckpoint = () => {
    panel.querySelector("#builder-checkpoint")?.addEventListener("click", () => {
      const form = panel.querySelector<HTMLElement>("#checkpoint-form");
      if (form) form.hidden = !form.hidden;
    });
    panel.querySelector("#checkpoint-submit")?.addEventListener("click", async () => {
      const url = (
        panel.querySelector("#checkpoint-url") as HTMLInputElement | null
      )?.value.trim();
      if (!url?.startsWith("https://")) {
        setMsg(msg, "Checkpoint URL must be https://", "error");
        return;
      }
      try {
        await submitCheckpoint({
          proposal_path: opts.proposal.path,
          url,
        });
        setMsg(msg, "Checkpoint saved.", "success");
        await refreshStatus();
      } catch (e) {
        if ((e as Error).message === "login_required") requireLogin("Sign in to file a checkpoint.");
        else setMsg(msg, (e as Error).message, "error");
      }
    });
  };

  const bindDone = (refresh?: () => Promise<void>) => {
    panel.querySelector("#builder-done")?.addEventListener("click", async () => {
      if (!opts.user) {
        requireLogin("Sign in as the proposer to mark this done.");
        return;
      }
      const allocationId =
        panel.querySelector<HTMLSelectElement>("#builder-allocation")?.value.trim() ||
        undefined;
      const ok = await confirmAction({
        title: "Mark this done?",
        body:
          listingPaysBuilder(opts.proposal)
            ? "Confirmed donors get a window to flag the work."
            : "Confirmed donors get a size-scaled window to flag (7, 14, or 30 days). If nobody flags, the clean branch is selected for keyholder review.",
        confirmLabel: "This is done",
      });
      if (!ok) return;
      setMsg(msg, "Opening the donor window…");
      try {
        const done = await markProposalDone({
          proposal_path: opts.proposal.path,
          proposal_id: opts.proposal.id || undefined,
          allocation_id: allocationId,
        });
        const days = done.window_days || 7;
        setMsg(msg, `Donors have ${days} days to flag.`, "success");
        if (refresh) await refresh();
      } catch (e) {
        const err = (e as Error).message;
        if (err === "login_required") {
          requireLogin("Sign in as the proposer to mark this done.");
        } else setMsg(msg, err, "error");
      }
    });
  };

  const bindFlag = (refresh?: () => Promise<void>) => {
    panel.querySelector("#builder-flag")?.addEventListener("click", async () => {
      if (!opts.user) {
        requireLogin("Sign in as a confirmed donor to flag this close.");
        return;
      }
      const reason = await promptText({
        title: "Flag this close?",
        body: "Explain why the work is not finished. Confirmed donors only. This opens a reviewer check.",
        placeholder: "What is missing or wrong…",
        confirmLabel: "Flag",
        validate: (v) =>
          v.trim().length < 40
            ? "Add more detail (at least 40 characters)."
            : null,
      });
      if (reason == null) return;
      const ok = await confirmAction({
        title: "Submit flag?",
        body: "This opens a reviewer check. Only confirmed donors on this project can do this.",
        confirmLabel: "Flag this close",
        danger: true,
      });
      if (!ok) return;
      setMsg(msg, "Opening reviewer check…");
      try {
        await flagProposalClose({
          proposal_path: opts.proposal.path,
          proposal_id: opts.proposal.id || undefined,
          reason: reason.trim(),
        });
        setMsg(msg, "Flagged. Reviewers will check the work.", "success");
        if (refresh) await refresh();
      } catch (e) {
        const err = (e as Error).message;
        if (err === "login_required") {
          requireLogin("Sign in as a confirmed donor to flag this close.");
        } else if (/donor|contributor|funder|confirmed/i.test(err)) {
          setMsg(
            msg,
            "Only confirmed donors of this project can flag this close.",
            "error",
          );
        } else setMsg(msg, err, "error");
      }
    });
  };

  const bindChallenge = () => {
    panel.querySelector("#builder-challenge")?.addEventListener("click", async () => {
      if (!opts.user) {
        requireLogin("Sign in to challenge this claim.");
        return;
      }
      const reason = await promptText({
        title: "Challenge as abandoned?",
        body: "Explain why this claim looks abandoned. Confirmed funders only — your note is included in the challenge PR.",
        defaultValue: "No progress / missed checkpoint",
        placeholder: "Short rationale…",
        confirmLabel: "Open challenge",
        validate: (v) =>
          v.trim().length < 12
            ? "Add a bit more detail (at least 12 characters)."
            : null,
      });
      if (reason == null) return;
      const ok = await confirmAction({
        title: "Submit abandoned-claim challenge?",
        body: "This opens a public challenge for reviewers. Only confirmed funders can do this.",
        confirmLabel: "Challenge",
        danger: true,
      });
      if (!ok) return;
      setMsg(msg, "Opening abandoned-claim challenge…");
      try {
        await submitAbandonedChallenge({
          proposal_path: opts.proposal.path,
          reason: reason.trim() || undefined,
        });
        setMsg(msg, "Challenge recorded.", "success");
      } catch (e) {
        const err = (e as Error).message;
        if (err === "login_required") requireLogin("Sign in to challenge this claim.");
        else if (/contributor|funder|confirmed/i.test(err)) {
          setMsg(
            msg,
            "Only confirmed funders of this project can open an abandoned-claim challenge.",
            "error",
          );
        } else setMsg(msg, err, "error");
      }
    });
  };

  const bindExtension = () => {
    panel
      .querySelector("#builder-request-extension")
      ?.addEventListener("click", async () => {
        if (!opts.user) {
          requireLogin("Sign in to request an extension.");
          return;
        }
        const ok = await confirmAction({
          title: "Request 30-day extension?",
          body: "Opens a reviewer ballot for one +30-day claim-window extension. You can only use this once per claim.",
          confirmLabel: "Request extension",
        });
        if (!ok) return;
        const btn = panel.querySelector<HTMLButtonElement>(
          "#builder-request-extension",
        );
        if (btn) btn.disabled = true;
        setMsg(msg, "Opening claim-extension ballot…");
        try {
          const result = await requestClaimExtension({
            proposal_path: opts.proposal.path,
          });
          setMsg(
            msg,
            `Extension ballot opened (${result.decision_id}). Reviewers vote on /reviewers and this project.`,
            "success",
          );
        } catch (e) {
          if (btn) btn.disabled = false;
          if ((e as Error).message === "login_required") {
            requireLogin("Sign in to request an extension.");
          } else setMsg(msg, (e as Error).message, "error");
        }
      });
  };

  try {
    await refreshStatus();
  } catch {
    /* keep static HTML */
  }
}
