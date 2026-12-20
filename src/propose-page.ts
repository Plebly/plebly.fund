import {
  authFetch,
  loginChoicesHtml,
  submitProposal,
  updateProposal,
} from "./auth";
import { fetchClaimParams, fetchPayIntent } from "./builder";
import {
  CLAIM_FLOOR_SATS,
  addressHrp,
  PROPOSALS_RAW,
  SUBMISSION_FEE_SATS,
  WORKERS_API,
  creatorLightningUiAllowed,
  escrowAddressMatchesNetwork,
  lightningAddressRequired,
  onchainPaymentsEnabled,
  networkLabel as bitcoinNetworkLabel,
} from "./config";
import { safeHrefAttr } from "./social-links";
import { bindFeePay, feePayHtml, type FeePayBinding } from "./fee-pay";
import { isBusy, runFormBusy } from "./form-busy";
import { sanitizePublicError } from "./public-errors";
import { extractBodySections, parseFrontMatter } from "./frontmatter";
import { clearListedProposalsCache } from "./github";
import { lightningPaySignMessage, payToSignMessage } from "./pay-to";
import { isLightningPayoutDestination } from "./payout-destination";
import { isSignet, signetFaucetLinksHtml } from "./signet";
import {
  clientCoverPrecheck,
  uploadProjectCover,
} from "./media";
import type { ShellContext } from "./profile-pages";
import {
  collectDependsOn,
  collectRelatedWork,
  dependsOnRowHtml,
  dependsOnSectionHtml,
  MAX_DEPENDS_ON,
  MAX_RELATED_WORK,
  relatedWorkRowHtml,
  relatedWorkSectionHtml,
  syncDependsOnKindUi,
  validateDependsOnDrafts,
  validateRelatedWorkDrafts,
} from "./propose-deps";
import {
  collectMilestoneDrafts,
  MAX_MILESTONES,
  milestoneEditorSectionHtml,
  milestoneFieldSelector,
  milestoneRowHtml,
  milestonesAllocatedTotal,
  milestonesFundingHint,
  removeMilestoneRow,
  validateMilestoneDrafts,
  type MilestoneDraft,
} from "./propose-milestones";
import { freshLinkedOrgs } from "./github-orgs-client";
import { parseTagList } from "./proposal-tags";
import { PROPOSAL_TEMPLATES } from "./proposal-templates";
import {
  applyNamedFieldErrors,
  clearControlFieldError,
  clearProposeFieldErrors,
  proposeReviewSummaryHtml,
  proposeWizardNavHtml,
  proposeWizardProgressHtml,
  PROPOSE_WIZARD_STEPS,
  proposeWizardStepIndex,
  readNamedValue,
  setControlFieldError,
  validateBasicsDraft,
  validateFundingTargetDraft,
  validateScopeDraft,
  type ProposeWizardStepId,
} from "./propose-wizard";
import { avatarImgHtml } from "./media";
import { href, orgHref, projectsHref, proposalHref } from "./router";
import { showApplicationWindow } from "./claim-mode-ui";
import {
  clearProposeDraft,
  loadProposeDraft,
  saveProposeDraft,
  type ProposeLocalDraft,
} from "./propose-draft";
import {
  hydrateAvatarSlots,
  orgAvatarSlotHtml,
} from "./profile-avatars";
import { bindTagInput, tagInputHtml } from "./tag-input";
import type {
  DependsOnEntry,
  ProposalMilestone,
  RelatedWorkEntry,
} from "./types";
import { EDITABLE_PROPOSAL_STATUSES } from "./types";
import { escapeHtml, formatSats } from "./util";

const PROPOSE_PATH = "/propose";

type Prefill = {
  path: string;
  id: string | null;
  title: string;
  proposal_type: "bounty" | "direct";
  tags: string[];
  parent_initiative: string | null;
  problem: string;
  deliverable: string;
  verification: string;
  out_of_scope: string;
  notes: string;
  target_sats: number | null;
  cover_image: string | null;
  milestones: ProposalMilestone[];
  depends_on: DependsOnEntry[];
  related_work: RelatedWorkEntry[];
  status: string;
  proposer_type: "individual" | "org";
  proposer_org_login: string | null;
  term_months?: number | null;
  cycle_sats?: number | null;
};

async function loadPrefill(editPath: string): Promise<Prefill | null> {
  let path = editPath.replace(/^\/+/, "");
  if (!path.startsWith("proposals/")) path = `proposals/${path}`;
  if (!path.endsWith(".md")) path = `${path}.md`;
  const res = await fetch(`${PROPOSALS_RAW}/${path}`);
  if (!res.ok) return null;
  const raw = await res.text();
  const { data, body } = parseFrontMatter(raw);
  const sections = extractBodySections(body);
  const status = String(data.status || "");
  if (!EDITABLE_PROPOSAL_STATUSES.has(status)) return null;
  const milestones = Array.isArray(data.milestones)
    ? (data.milestones as ProposalMilestone[])
    : [];
  const depends_on = Array.isArray(data.depends_on)
    ? (data.depends_on as DependsOnEntry[])
    : [];
  const related_work = Array.isArray(data.related_work)
    ? (data.related_work as RelatedWorkEntry[])
    : [];
  const tags = Array.isArray(data.tags)
    ? data.tags.filter((t): t is string => typeof t === "string")
    : [];
  return {
    path,
    id: typeof data.id === "string" && data.id.trim() ? data.id.trim() : null,
    title: String(data.title || ""),
    proposal_type:
      String(data.proposal_type || "bounty").toLowerCase() === "direct"
        ? "direct"
        : "bounty",
    tags,
    parent_initiative:
      typeof data.parent_initiative === "string"
        ? data.parent_initiative
        : null,
    problem: sections.problem || "",
    deliverable: sections.deliverable || "",
    verification: sections.verification || "",
    out_of_scope: sections["out of scope"] || "",
    notes: sections.notes || "",
    target_sats:
      typeof data.target_sats === "number" ? data.target_sats : null,
    cover_image:
      typeof data.cover_image === "string" ? data.cover_image : null,
    milestones,
    depends_on,
    related_work,
    status,
    proposer_type:
      String(data.proposer_type || "").toLowerCase() === "org"
        ? "org"
        : "individual",
    proposer_org_login: (() => {
      if (String(data.proposer_type || "").toLowerCase() !== "org") return null;
      const p = data.proposer;
      if (!p || typeof p !== "object") return null;
      const gh = (p as { github?: unknown }).github;
      return typeof gh === "string" && gh.trim() ? gh.trim() : null;
    })(),
    term_months: typeof data.term_months === "number" ? data.term_months : null,
    cycle_sats: typeof data.cycle_sats === "number" ? data.cycle_sats : null,
  };
}

type BridgeSource = {
  owner: string;
  repo: string;
  number: number;
  html_url: string;
  author_login?: string | null;
};

async function loadBridgeSource(sourceUrl: string): Promise<{
  source_issue: BridgeSource;
  title: string;
  problem: string;
  draft: { pr_url: string } | null;
} | null> {
  const api = WORKERS_API.replace(/\/$/, "");
  const res = await authFetch(
    `${api}/bridge/source?url=${encodeURIComponent(sourceUrl)}`,
  );
  if (!res.ok) return null;
  return (await res.json()) as {
    source_issue: BridgeSource;
    title: string;
    problem: string;
    draft: { pr_url: string } | null;
  };
}

async function fetchListingFundingRoute(): Promise<"multisig" | "direct-builder"> {
  try {
    const res = await fetch(`${WORKERS_API}/parameters`);
    if (!res.ok) return "direct-builder";
    const data = (await res.json()) as { funding_route?: string };
    return data.funding_route === "multisig" ? "multisig" : "direct-builder";
  } catch {
    return "direct-builder";
  }
}

export async function renderPropose(ctx: ShellContext): Promise<void> {
  const app = document.querySelector<HTMLDivElement>("#app")!;
  const params = new URLSearchParams(location.search);
  const editParam = params.get("edit");
  const sourceParam = params.get("source");
  const bridgeParam = params.get("bridge");
  const returnPath = editParam
    ? `${PROPOSE_PATH}?edit=${encodeURIComponent(editParam)}`
    : sourceParam
      ? `${PROPOSE_PATH}?bridge=1&source=${encodeURIComponent(sourceParam)}`
      : PROPOSE_PATH;

  if (!ctx.user) {
    app.innerHTML = ctx.shell(`
      <section class="wrap-wide detail propose-page auth-gate">
        <div class="auth-gate-card">
          <h1>${editParam ? "Edit proposal" : "Start a project"}</h1>
          <p class="lede">Sign in to ${editParam ? "edit this listing" : "list a project"}.</p>
          ${loginChoicesHtml(undefined, returnPath)}
        </div>
      </section>
    `);
    return;
  }
  const user = ctx.user;

  let prefill: Prefill | null = null;
  let bridgeSource: BridgeSource | null = null;
  let bridgeDraftPr: string | null = null;
  if (editParam) {
    app.innerHTML = ctx.shell(
      `<section class="wrap-wide detail propose-page"><p class="loading">Loading proposal…</p></section>`,
    );
    prefill = await loadPrefill(editParam);
    if (!prefill) {
      app.innerHTML = ctx.shell(`
        <section class="wrap-wide detail propose-page">
          <h1>Cannot edit</h1>
          <p class="lede">This listing was not found, or it is past the point where the proposer can edit.</p>
          <p><a class="btn" href="${projectsHref()}">Browse projects</a></p>
        </section>
      `);
      return;
    }
  } else if (sourceParam && (bridgeParam === "1" || sourceParam.includes("github.com"))) {
    app.innerHTML = ctx.shell(
      `<section class="wrap-wide detail propose-page"><p class="loading">Loading GitHub issue…</p></section>`,
    );
    const bridge = await loadBridgeSource(sourceParam);
    if (!bridge) {
      app.innerHTML = ctx.shell(`
        <section class="wrap-wide detail propose-page">
          <h1>Cannot load issue</h1>
          <p class="lede">Install the Plebly GitHub App on that repository (required for private issues), or check the URL.</p>
          <p><a class="btn" href="${href("/propose")}">Start without bridge</a></p>
        </section>
      `);
      return;
    }
    bridgeSource = bridge.source_issue;
    bridgeDraftPr = bridge.draft?.pr_url || null;
    prefill = {
      path: "",
      id: null,
      title: bridge.title,
      proposal_type: "bounty",
      tags: [],
      parent_initiative: null,
      problem: bridge.problem,
      deliverable: "",
      verification: "",
      out_of_scope: "",
      notes: `Bridged from ${bridge.source_issue.html_url}`,
      target_sats: null,
      cover_image: null,
      milestones: [],
      depends_on: [],
      related_work: [
        {
          label: `GitHub #${bridge.source_issue.number}`,
          url: bridge.source_issue.html_url,
        },
      ],
      status: "pr_open",
      proposer_type: "individual",
      proposer_org_login: null,
    };
  }

  const isEdit = Boolean(editParam && prefill);
  const isBridge = Boolean(bridgeSource && !isEdit);
  const feeLabel = formatSats(SUBMISSION_FEE_SATS);
  const networkLabel = bitcoinNetworkLabel();
  const linkedOrgs = freshLinkedOrgs(user);
  const canOrgPropose = Boolean(user.id.startsWith("github:"));
  const editProposerType =
    prefill?.proposer_type === "org" ? ("org" as const) : ("individual" as const);
  const editOrgLogin = prefill?.proposer_org_login || "";
  let claimModeDefault = "proposer_select";
  let claimWindowPresets = [3, 7, 14, 30, 90];
  let claimWindowDefault = 7;
  let listingFee = true;
  if (!isEdit) {
    try {
      const params = await fetchClaimParams();
      if (params.listing_fee_enabled === false) listingFee = false;
      if (params.claim_mode_default === "first_bonded") {
        claimModeDefault = "first_bonded";
      }
      if (
        Array.isArray(params.claim_window_days_presets) &&
        params.claim_window_days_presets.length
      ) {
        claimWindowPresets = params.claim_window_days_presets.map(Number);
      }
      if (typeof params.claim_window_days_default === "number") {
        claimWindowDefault = params.claim_window_days_default;
      }
    } catch {
      /* optional */
    }
  }
  const fundingRoute = await fetchListingFundingRoute();
  const directBuilder = fundingRoute === "direct-builder";
  const windowChips = claimWindowPresets
    .map(
      (d) =>
        `<label class="chip"><input type="radio" name="claim_window_days" value="${d}"${
          d === claimWindowDefault ? " checked" : ""
        } /> ${d} days</label>`,
    )
    .join("\n                  ");

  const reviewLede = isEdit
    ? "Confirm the amend, then save. Lifecycle fields stay intact."
    : listingFee
      ? `Confirm the draft, then pay the ${feeLabel} submission fee on ${networkLabel}.`
      : "Confirm the draft, then submit it. A reviewer posts it.";
  const savedDraft = !isEdit && !isBridge ? loadProposeDraft() : null;

  app.innerHTML = ctx.shell(`
    <section class="wrap-wide detail propose-page propose-wizard">
      <header class="propose-wizard-header">
        <h1>${isEdit ? "Edit proposal" : isBridge ? "Complete bridged proposal" : "Start a project"}</h1>
        ${
          isBridge && bridgeSource
            ? `<div class="edit-banner" role="status">
              <p>Bridged from ${
                (() => {
                  const h = safeHrefAttr(bridgeSource.html_url);
                  const label = `${escapeHtml(bridgeSource.owner)}/${escapeHtml(bridgeSource.repo)}#${bridgeSource.number}`;
                  return h
                    ? `<a href="${h}" target="_blank" rel="noreferrer">${label}</a>`
                    : label;
                })()
              }${
                (() => {
                  const h = safeHrefAttr(bridgeDraftPr);
                  return h
                    ? ` · <a href="${h}" target="_blank" rel="noreferrer">draft PR</a>`
                    : "";
                })()
              }</p>
              <p class="hint">Finish Deliverable / Verification / Out of scope${listingFee ? ", then pay the fee" : ""}. This stores a draft until a reviewer posts it.</p>
            </div>`
            : isEdit
            ? `<div class="edit-banner" role="status">
                <p>Editing listed project · status <span class="pill">${escapeHtml(prefill!.status)}</span></p>
                <p class="edit-banner-path mono">${escapeHtml(prefill!.path)}</p>
                <p class="edit-banner-actions">
                  <a href="${proposalHref(prefill!.path, prefill!.id)}">← Back to project</a>
                </p>
              </div>`
            : `${
                listingFee
                  ? `<p class="lede">Fee: ${escapeHtml(feeLabel)} on ${escapeHtml(networkLabel)}.${
                      isSignet()
                        ? ` Signet test coins — ${signetFaucetLinksHtml({ className: "signet-faucet-links" })}.`
                        : ""
                    }</p>`
                  : ""
              }${
                directBuilder
                  ? `<p class="lede">New listings pay the builder.</p>`
                  : ""
              }`
        }
      </header>

      <div id="propose-wizard-progress-host">
        ${proposeWizardProgressHtml("basics")}
      </div>

      <form id="propose-form" class="form-panel form-panel-wide propose-wizard-form" novalidate>
        <div class="propose-wizard-step-meta" id="propose-wizard-step-meta">
          <p class="propose-wizard-kicker"><span id="propose-wizard-step-count">Step 1 of ${PROPOSE_WIZARD_STEPS.length}</span></p>
          <h2 id="propose-wizard-step-title" tabindex="-1">${escapeHtml(PROPOSE_WIZARD_STEPS[0].title)}</h2>
          <p class="lede propose-wizard-step-lede" id="propose-wizard-step-lede">${escapeHtml(PROPOSE_WIZARD_STEPS[0].lede)}</p>
        </div>

        <section class="propose-wizard-panel" data-wizard-step="basics" aria-labelledby="propose-wizard-step-title">
          <fieldset class="form-block">
            ${
              isEdit
                ? ""
                : `<label class="field">
                <span>Start from template <em class="optional">(optional)</em></span>
                <select id="proposal-template">
                  <option value="">Choose a starter template (fills the draft)…</option>
                  ${PROPOSAL_TEMPLATES.map((template) => `<option value="${template.id}">${template.label}</option>`).join("")}
                </select>
              </label>`
            }
            <label class="field">
              <span>Title</span>
              <input name="title" required minlength="3" maxlength="200" placeholder="Short, specific name for the project" value="${escapeHtml(prefill?.title || "")}" />
            </label>
            <fieldset class="field propose-identity">
              <legend class="propose-identity-legend">Propose as</legend>
              ${
                isEdit
                  ? `<p class="hint" role="status">Proposed as ${
                      editProposerType === "org" && editOrgLogin
                        ? `<a href="${orgHref(editOrgLogin)}">@${escapeHtml(editOrgLogin)}</a> (organization)`
                        : "you (individual)"
                    } · identity locked after submit</p>
                  <input type="hidden" name="proposer_type" value="${editProposerType}" />
                  ${
                    editProposerType === "org" && editOrgLogin
                      ? `<input type="hidden" name="proposer_org_login" value="${escapeHtml(editOrgLogin)}" />`
                      : ""
                  }`
                  : `<label class="radio-row"><input type="radio" name="proposer_type" value="individual" checked /><span><strong>Me (individual)</strong></span></label>
              <label class="radio-row"><input type="radio" name="proposer_type" value="org" id="proposer-type-org"${
                canOrgPropose ? "" : " disabled"
              } /><span><strong>GitHub organization</strong> (linked admin)</span></label>
              <div id="propose-org-slot" class="identity-org-slot" hidden>
                <label class="field" for="propose-org-login">
                  <span>Organization</span>
                  <select name="proposer_org_login" id="propose-org-login" aria-describedby="propose-org-hint">
                    <option value="">Select a linked org…</option>
                    ${linkedOrgs
                      .map(
                        (o) =>
                          `<option value="${escapeHtml(o.login)}">@${escapeHtml(o.login)}</option>`,
                      )
                      .join("")}
                  </select>
                </label>
                <div id="propose-org-preview" class="claim-org-preview"></div>
                <p class="hint" id="propose-org-hint">${
                  linkedOrgs.length
                    ? `Using orgs linked on <a href="${href("/account", "", "#account-orgs")}">Account</a>.`
                    : canOrgPropose
                      ? `No linked orgs. <a href="${href("/account", "", "#account-orgs")}">Link GitHub orgs</a> on Account first.`
                      : `Org propose requires a GitHub session. <a href="${href("/account", "", "#account-orgs")}">Account</a>`
                }</p>
              </div>`
              }
            </fieldset>
            <fieldset class="field propose-type">
              <span>Proposal type</span>
              <label class="radio-row"><input type="radio" name="proposal_type" value="bounty" ${String(prefill?.proposal_type || "bounty") !== "direct" ? "checked" : ""} /><span><strong>Bounty</strong>: ${
                directBuilder
                  ? "builders apply. Donors pay the awarded builder."
                  : "builders apply with a bond and get paid after review"
              }</span></label>
              <label class="radio-row"><input type="radio" name="proposal_type" value="direct" ${String(prefill?.proposal_type) === "direct" ? "checked" : ""} /><span><strong>Campaign</strong>: ${
                directBuilder
                  ? onchainPaymentsEnabled()
                    ? "you name an address. Donors pay it."
                    : "you name a Lightning Address. Donors pay it."
                  : "charity or cause — you receive donations, no builder claim"
              }</span></label>
            </fieldset>
            <fieldset class="field propose-pay-to" data-pay-to hidden>
              <span>Listing signing address (gifts do not go here)</span>
              <p class="field-hint">${
                onchainPaymentsEnabled()
                  ? "Donors pay this address. Use an address that no other listing uses."
                  : "This address signs the listing. Donors pay the Lightning Address. Use an address that no other listing uses."
              }</p>
              <input name="pay_to_address" class="mono" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(bitcoinNetworkLabel() === "signet" ? "tb1q…" : "bc1q…")}" />
              <p class="field-hint">Sign this exact message with that address in Sparrow or Electrum. It includes this listing's id. Donors see the address only when the signature matches. Use a P2WPKH address.</p>
              <input type="hidden" name="reserved_proposal_id" value="" />
              <code class="mono" id="propose-pay-to-message"></code>
              <label>Signature
                <textarea name="pay_to_signature" class="mono" rows="3" autocomplete="off" spellcheck="false"></textarea>
              </label>
            </fieldset>
            ${
              creatorLightningUiAllowed()
                ? `<fieldset class="field propose-ln" data-ln-pay hidden>
              <span>Lightning Address ${
                onchainPaymentsEnabled() ? `<em class="optional">(optional)</em>` : ""
              }</span>
              <p class="field-hint">${
                onchainPaymentsEnabled()
                  ? "Donors can also pay this address. Sign the message with the same pay-to address."
                  : "Donors pay this address. Sign the message with the pay-to address."
              }</p>
              <input name="lightning_address" class="mono" autocomplete="off" spellcheck="false" placeholder="you@wallet.com or lnurl1…" />
              <code class="mono" id="propose-ln-message"></code>
              <label>Lightning signature
                <textarea name="lightning_signature" class="mono" rows="3" autocomplete="off" spellcheck="false"></textarea>
              </label>
            </fieldset>`
                : ""
            }
            <fieldset class="field propose-direct-term" data-direct-term hidden>
              <span>Recurring payout <em class="optional">(optional)</em></span>
              <p class="field-hint">Leave both empty to pay the balance each month. Set both to pay one cycle per month.</p>
              <label>Months
                <input name="term_months" type="number" min="1" max="36" step="1" inputmode="numeric" value="${escapeHtml(String(prefill?.term_months || ""))}" />
              </label>
              <label>Sats each cycle
                <input name="cycle_sats" type="number" min="574" step="1" inputmode="numeric" value="${escapeHtml(String(prefill?.cycle_sats || ""))}" />
              </label>
            </fieldset>
            <fieldset class="field propose-claim-mode" data-claim-mode-fields>
              <span>Who gets the claim</span>
              <label class="radio-row"><input type="radio" name="claim_mode" value="proposer_select"${
                claimModeDefault !== "first_bonded" ? " checked" : ""
              } /><span><strong>I pick</strong>: ${
                directBuilder
                  ? "builders apply for a window; you choose one. If you don’t, the earliest applicant wins."
                  : "builders apply with bond for a window; you choose one. If you don’t, earliest bonded wins."
              }</span></label>
              <label class="radio-row"><input type="radio" name="claim_mode" value="first_bonded"${
                claimModeDefault === "first_bonded" ? " checked" : ""
              } /><span><strong>${directBuilder ? "First to apply" : "First bonded"}</strong>: ${
                directBuilder
                  ? "the first builder to apply gets the exclusive claim."
                  : "first builder who pays the claim bond gets the exclusive claim."
              }</span></label>
              <div class="claim-window-presets" data-claim-window-presets${
                showApplicationWindow(
                  String(prefill?.proposal_type || "bounty"),
                  claimModeDefault,
                )
                  ? ""
                  : " hidden"
              }>
                <span class="field-hint">Application window (starts when the project opens for builders)</span>
                <div class="chip-row">
                  ${windowChips}
                </div>
              </div>
            </fieldset>
            <div class="field">
              <span>Tags <em class="optional">(optional)</em></span>
              ${tagInputHtml({
                id: "propose-tags",
                name: "tags",
                tags: prefill?.tags || [],
                placeholder: "Type a tag, then Enter",
              })}
            </div>
            <label class="field">
              <span>Commons / parent initiative <em class="optional">(optional)</em></span>
              <input name="parent_initiative" maxlength="200" placeholder="e.g. Bitcoin Core Commons" value="${escapeHtml(prefill?.parent_initiative || "")}" />
              <span class="field-hint">Use a shared initiative name to group related proposals. This does not create governance authority.</span>
            </label>
            <div class="field cover-field">
              <span>Cover image <em class="optional">(optional)</em></span>
              <input type="file" id="propose-cover-input" class="cover-file-input" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" hidden />
              <div class="cover-picker" id="propose-cover-picker">
                <button type="button" class="cover-pick-btn" id="propose-cover-pick">
                  <span class="cover-pick-label">Choose cover</span>
                  <span class="cover-pick-meta">JPEG, PNG, or WebP · max 2 MiB · 16:9 works best</span>
                </button>
              </div>
              <div class="cover-preview" id="propose-cover-preview" hidden>
                <div class="cover-preview-frame">
                  <img id="propose-cover-img" alt="" />
                  <div class="cover-preview-status" id="propose-cover-status" hidden></div>
                </div>
                <div class="cover-preview-actions">
                  <button type="button" class="btn ghost" id="propose-cover-replace">Replace</button>
                  <button type="button" class="btn ghost" id="propose-cover-clear">Remove</button>
                </div>
              </div>
              <span class="field-hint" id="propose-cover-hint" hidden></span>
            </div>
          </fieldset>
        </section>

        <section class="propose-wizard-panel" data-wizard-step="scope" hidden aria-labelledby="propose-wizard-step-title">
          <fieldset class="form-block">
            <label class="field">
              <span>Problem &amp; audience</span>
              <textarea name="problem" required minlength="40" rows="5" placeholder="What problem are you solving? Who benefits? Why is this good for Bitcoin?">${escapeHtml(prefill?.problem || "")}</textarea>
            </label>
            <label class="field">
              <span>Plan &amp; deliverables</span>
              <textarea name="deliverable" required minlength="40" rows="6" placeholder="Concrete artifacts you will produce: code, docs, research, designs. Include license intent (FOSS).">${escapeHtml(prefill?.deliverable || "")}</textarea>
            </label>
            <label class="field">
              <span>Verification</span>
              <textarea name="verification" required minlength="40" rows="5" placeholder="Steps a reviewer can follow to confirm completion: commands, URLs, acceptance criteria.">${escapeHtml(prefill?.verification || "")}</textarea>
              <span class="field-hint">Two independent reviewers should reach the same yes/no conclusion. Numbered steps (1. 2.) render as a checklist on the project page.</span>
            </label>
            <label class="field">
              <span>Out of scope</span>
              <textarea name="out_of_scope" required minlength="10" rows="3" placeholder="What this project explicitly does not include.">${escapeHtml(prefill?.out_of_scope || "")}</textarea>
            </label>
            <label class="field">
              <span>Notes <em class="optional">(optional)</em></span>
              <textarea name="notes" maxlength="4000" rows="3" placeholder="Freeform context. Prefer Related work for structured https links.">${escapeHtml(prefill?.notes || "")}</textarea>
            </label>
          </fieldset>
        </section>

        <section class="propose-wizard-panel" data-wizard-step="funding" hidden aria-labelledby="propose-wizard-step-title">
          <fieldset class="form-block">
            <label class="field">
              <span>Target funding <em class="optional">(optional)</em></span>
              <input name="target_sats" id="propose-target-sats" type="number" min="${CLAIM_FLOOR_SATS}" step="1" placeholder="e.g. 5000000" value="${prefill?.target_sats != null ? escapeHtml(String(prefill.target_sats)) : ""}" />
              <span class="field-hint">${
                directBuilder
                  ? `Optional. If set, minimum is ${CLAIM_FLOOR_SATS.toLocaleString("en-US")} sats. Targets ≥ 1,000,000 sats require at least one milestone.`
                  : `Optional. If set, minimum is ${CLAIM_FLOOR_SATS.toLocaleString("en-US")} sats (claim floor). Targets ≥ 1,000,000 sats require at least one milestone.`
              }</span>
            </label>
          </fieldset>
          ${milestoneEditorSectionHtml()}
        </section>

        <section class="propose-wizard-panel" data-wizard-step="context" hidden aria-labelledby="propose-wizard-step-title">
          ${dependsOnSectionHtml()}
          ${relatedWorkSectionHtml()}
        </section>

        <section class="propose-wizard-panel" data-wizard-step="review" hidden aria-labelledby="propose-wizard-step-title">
          <div id="propose-review-host"></div>
          ${
            isEdit || !listingFee
              ? ""
              : `<fieldset class="form-block propose-fee-block">
            <legend>Submission fee</legend>
            ${feePayHtml({
              id: "propose-fee",
              amountSats: SUBMISSION_FEE_SATS,
              address: null,
              txidName: "submission_fee_txid",
              note: "Your fee address is issued on this step.",
              initialTxid: savedDraft?.fee_txid,
            })}
          </fieldset>`
          }
        </section>

        <p class="form-msg" id="propose-msg" hidden></p>
        ${proposeWizardNavHtml({ current: "basics", isEdit, isBridge, listingFee })}
        ${
          isEdit
            ? `<p class="propose-wizard-cancel"><a class="btn ghost" href="${proposalHref(prefill!.path, prefill!.id)}">Cancel</a></p>`
            : ""
        }
      </form>
    </section>
  `);

  let feePay: FeePayBinding | null =
    isEdit || !listingFee ? null : await bindFeePay(document, "propose-fee");

  const mountProposeFee = async () => {
    if (isEdit) return;
    const block = form.querySelector(".propose-fee-block");
    if (!block) return;
    const existingTxid = feePay?.getTxid() || savedDraft?.fee_txid || "";
    feePay?.stop();
    feePay = null;
    block.innerHTML = `<legend>Submission fee</legend><p class="muted">Issuing your fee address…</p>`;
    try {
      const intent = await fetchPayIntent("submission_fee");
      const addr =
        intent.address && escrowAddressMatchesNetwork(intent.address)
          ? intent.address
          : null;
      block.innerHTML = `<legend>Submission fee</legend>${feePayHtml({
        id: "propose-fee",
        amountSats: intent.required_sats,
        address: addr,
        txidName: "submission_fee_txid",
        assigned: Boolean(addr),
        note:
          intent.mode === "unique"
            ? "Required to open a proposal. Exact amount on-chain to this address only."
            : "Required to open a proposal. Exact amount on-chain.",
        initialTxid: existingTxid,
      })}`;
      feePay = await bindFeePay(document, "propose-fee");
    } catch (err) {
      const text =
        err instanceof Error ? err.message : "Could not issue a fee address";
      block.innerHTML = `<legend>Submission fee</legend><p class="field-hint">${escapeHtml(text)}</p><button type="button" class="btn ghost" id="propose-fee-retry">Try again</button>`;
      document.getElementById("propose-fee-retry")?.addEventListener("click", () => {
        void mountProposeFee();
      });
    }
  };
  const form = document.getElementById("propose-form") as HTMLFormElement;
  const msg = document.getElementById("propose-msg")!;
  const milestonesList = document.getElementById("milestones-list")!;
  const milestonesEmpty = document.getElementById("milestones-empty");
  const milestonesTotal = document.getElementById("milestones-total");
  const milestonesHint = document.getElementById("milestones-funding-hint");
  const targetInput = document.getElementById(
    "propose-target-sats",
  ) as HTMLInputElement | null;
  const dependsList = document.getElementById("depends-on-list")!;
  const dependsEmpty = document.getElementById("depends-on-empty");
  const relatedList = document.getElementById("related-work-list")!;
  const relatedEmpty = document.getElementById("related-work-empty");
  const progressHost = document.getElementById("propose-wizard-progress-host")!;
  const reviewHost = document.getElementById("propose-review-host")!;
  const stepTitleEl = document.getElementById("propose-wizard-step-title")!;
  const stepLedeEl = document.getElementById("propose-wizard-step-lede")!;
  const stepCountEl = document.getElementById("propose-wizard-step-count")!;

  const tagsInput = bindTagInput(document, "propose-tags");
  let coverUrl: string | null =
    prefill?.cover_image || savedDraft?.cover_image || null;
  let coverUploading = false;
  let currentStep: ProposeWizardStepId = "basics";

  const persistDraft = () => {
    if (isEdit || isBridge) return;
    const draft: ProposeLocalDraft = {
      v: 1,
      saved_at: Date.now(),
      step: currentStep,
      title: readNamedValue(form, "title"),
      proposer_type:
        readNamedValue(form, "proposer_type") === "org" ? "org" : "individual",
      proposer_org_login: readNamedValue(form, "proposer_org_login"),
      proposal_type:
        readNamedValue(form, "proposal_type") === "direct" ? "direct" : "bounty",
      claim_mode:
        readNamedValue(form, "claim_mode") === "first_bonded"
          ? "first_bonded"
          : "proposer_select",
      claim_window_days: Number(readNamedValue(form, "claim_window_days") || 7),
      tags: tagsInput?.getTags() || [],
      parent_initiative: readNamedValue(form, "parent_initiative"),
      problem: readNamedValue(form, "problem"),
      deliverable: readNamedValue(form, "deliverable"),
      verification: readNamedValue(form, "verification"),
      out_of_scope: readNamedValue(form, "out_of_scope"),
      notes: readNamedValue(form, "notes"),
      target_sats: readNamedValue(form, "target_sats"),
      cover_image: coverUrl,
      fee_txid: feePay?.getTxid() || "",
      milestones: collectMilestoneDrafts(milestonesList),
      depends_on: collectDependsOn(dependsList),
      related_work: collectRelatedWork(relatedList),
    };
    saveProposeDraft(draft);
  };
  let persistTimer = 0;
  const schedulePersist = () => {
    window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(persistDraft, 200);
  };

  let reservedProposalId = "";
  let reserveInflight: Promise<void> | null = null;
  const syncClaimModeFields = () => {
    const bounty =
      readNamedValue(form, "proposal_type") !== "direct";
    const modeFields = form.querySelector<HTMLElement>("[data-claim-mode-fields]");
    const presets = form.querySelector<HTMLElement>("[data-claim-window-presets]");
    if (modeFields) modeFields.hidden = !bounty;
    const termFields = form.querySelector<HTMLElement>("[data-direct-term]");
    if (termFields) termFields.hidden = bounty || directBuilder;
    const payToFields = form.querySelector<HTMLElement>("[data-pay-to]");
    const showPayTo = !bounty && directBuilder && !isEdit;
    if (payToFields) payToFields.hidden = !showPayTo;
    const lnFields = form.querySelector<HTMLElement>("[data-ln-pay]");
    if (lnFields) lnFields.hidden = !showPayTo;
    const payMsg = form.querySelector("#propose-pay-to-message");
    if (payMsg) {
      const addr = readNamedValue(form, "pay_to_address") || "";
      payMsg.textContent = !reservedProposalId
        ? "Reserving a listing id…"
        : addr
          ? payToSignMessage(addr, reservedProposalId)
          : "Enter a P2WPKH address. The message to sign includes this listing.";
    }
    const lnMsg = form.querySelector("#propose-ln-message");
    if (lnMsg) {
      const ln = readNamedValue(form, "lightning_address") || "";
      lnMsg.textContent =
        !reservedProposalId || !ln
          ? "Enter a Lightning Address. The message to sign includes this listing."
          : lightningPaySignMessage(ln, reservedProposalId);
    }
    if (showPayTo && !reservedProposalId && !reserveInflight) {
      reserveInflight = (async () => {
        const res = await authFetch(`${WORKERS_API.replace(/\/$/, "")}/proposals/reserve-id`, {
          method: "POST",
        });
        const data = (await res.json().catch(() => ({}))) as {
          proposal_id?: string;
          error?: string;
        };
        if (!res.ok || !data.proposal_id) {
          if (payMsg) payMsg.textContent = data.error || "Could not reserve a listing id.";
          return;
        }
        reservedProposalId = data.proposal_id;
        const hidden = form.querySelector<HTMLInputElement>(
          'input[name="reserved_proposal_id"]',
        );
        if (hidden) hidden.value = reservedProposalId;
        syncClaimModeFields();
      })().finally(() => {
        reserveInflight = null;
      });
    }
    const showWindow = showApplicationWindow(
      readNamedValue(form, "proposal_type") || "bounty",
      readNamedValue(form, "claim_mode") || "proposer_select",
    );
    if (presets) {
      presets.hidden = !showWindow;
      presets.querySelectorAll<HTMLInputElement>("input").forEach((el) => {
        el.disabled = !showWindow;
      });
    }
  };
  form
    .querySelectorAll('input[name="proposal_type"], input[name="claim_mode"]')
    .forEach((el) => el.addEventListener("change", syncClaimModeFields));
  syncClaimModeFields();

  const syncProposeOrgSlot = () => {
    if (isEdit) return;
    const org =
      (
        form.querySelector(
          'input[name="proposer_type"]:checked',
        ) as HTMLInputElement | null
      )?.value === "org";
    const slot = form.querySelector<HTMLElement>("#propose-org-slot");
    const select = form.querySelector<HTMLSelectElement>("#propose-org-login");
    const preview = form.querySelector<HTMLElement>("#propose-org-preview");
    const linked = freshLinkedOrgs(user);
    if (select) {
      const prev = org ? select.value : "";
      select.disabled = !org;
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
      if (!org) select.value = "";
    }
    if (preview) {
      preview.innerHTML =
        org && linked.length
          ? linked
              .map(
                (o) =>
                  `<a class="claim-org-preview-item" href="${orgHref(o.login)}">${
                    o.avatar_url
                      ? avatarImgHtml(o.avatar_url, "avatar", 22)
                      : orgAvatarSlotHtml(o.login)
                  }@${escapeHtml(o.login)}</a>`,
              )
              .join("")
          : "";
      if (preview.innerHTML) void hydrateAvatarSlots(preview);
    }
    if (slot) slot.hidden = !org;
  };
  form
    .querySelectorAll('input[name="proposer_type"]')
    .forEach((el) => el.addEventListener("change", syncProposeOrgSlot));
  syncProposeOrgSlot();

  let maxReachedIdx = 0;

  const showWizardMsg = (text: string, kind: "" | "error" = "") => {
    if (!text) {
      msg.hidden = true;
      msg.textContent = "";
      msg.className = "form-msg";
      return;
    }
    msg.hidden = false;
    msg.textContent =
      kind === "error"
        ? sanitizePublicError(
            text,
            "Could not complete this step. Try again in a few minutes.",
          )
        : text;
    msg.className = kind === "error" ? "form-msg error" : "form-msg";
  };

  const focusControl = (control: HTMLElement | null | undefined) => {
    if (!control) return;
    control.focus?.();
    control.scrollIntoView?.({ behavior: "smooth", block: "center" });
  };

  const showNamedFieldErrors = (
    errors: { field: string; message: string }[],
  ): boolean => {
    showWizardMsg("");
    const first = applyNamedFieldErrors(form, errors);
    focusControl(first);
    return false;
  };

  const showMilestoneValidation = (
    checked: ReturnType<typeof validateMilestoneDrafts>,
  ): boolean => {
    if (checked.ok) return true;
    showWizardMsg("");
    const focus = checked.focus;
    if (focus?.type === "row") {
      const row = milestonesList.querySelectorAll<HTMLElement>(
        ".milestone-editor-row",
      )[focus.index];
      const control = row?.querySelector(milestoneFieldSelector(focus.field));
      focusControl(setControlFieldError(control, focus.message));
      return false;
    }
    if (focus?.type === "block") {
      const host =
        document.getElementById("milestones-block") ||
        document.getElementById("propose-target-sats")?.closest(".field");
      if (host) {
        host.classList.add("is-invalid");
        let err = host.querySelector<HTMLElement>(":scope > .field-error");
        if (!err) {
          err = document.createElement("p");
          err.className = "field-error";
          err.setAttribute("role", "alert");
          const foot = host.querySelector(".milestone-editor-foot");
          if (foot) foot.insertAdjacentElement("beforebegin", err);
          else host.appendChild(err);
        }
        err.textContent = focus.message;
        focusControl(
          (document.getElementById("add-milestone-btn") as HTMLElement | null) ||
            (document.getElementById("propose-target-sats") as HTMLElement | null),
        );
      }
      return false;
    }
    showWizardMsg(checked.error, "error");
    return false;
  };

  const showDepValidation = (
    list: HTMLElement,
    checked:
      | { ok: true }
      | {
          ok: false;
          focus: { index: number; field: string; message: string };
        },
    fieldClass: { label: string; ref?: string; url?: string },
  ): boolean => {
    if (checked.ok) return true;
    showWizardMsg("");
    const row = list.querySelectorAll<HTMLElement>(".dep-editor-row")[
      checked.focus.index
    ];
    const sel =
      checked.focus.field === "label"
        ? fieldClass.label
        : checked.focus.field === "url"
          ? fieldClass.url || ".dep-ref"
          : fieldClass.ref || ".dep-ref";
    const control = row?.querySelector(sel);
    focusControl(setControlFieldError(control, checked.focus.message));
    return false;
  };

  const refreshReviewSummary = () => {
    const fd = new FormData(form);
    const targetRaw = fd.get("target_sats");
    const target_sats =
      targetRaw && String(targetRaw).length ? Number(targetRaw) : null;
    const drafts = collectMilestoneDrafts(milestonesList);
    const proposer_type = isEdit
      ? editProposerType
      : String(fd.get("proposer_type") || "individual") === "org"
        ? ("org" as const)
        : ("individual" as const);
    const proposer_org_login = isEdit
      ? editOrgLogin || null
      : String(fd.get("proposer_org_login") || "").trim() || null;
    const youLabel =
      user.username || user.github
        ? `You (@${user.username || user.github})`
        : "You (individual)";
    reviewHost.innerHTML = proposeReviewSummaryHtml({
      title: String(fd.get("title") || ""),
      proposal_type:
        String(fd.get("proposal_type") || "bounty") === "direct"
          ? "direct"
          : "bounty",
      tags: tagsInput?.getTags() || parseTagList(String(fd.get("tags") || "")),
      parent_initiative:
        String(fd.get("parent_initiative") || "").trim() || null,
      cover_image: coverUrl,
      problem: String(fd.get("problem") || ""),
      deliverable: String(fd.get("deliverable") || ""),
      verification: String(fd.get("verification") || ""),
      out_of_scope: String(fd.get("out_of_scope") || ""),
      notes: String(fd.get("notes") || "").trim() || null,
      target_sats: Number.isFinite(target_sats as number) ? target_sats : null,
      milestones: drafts,
      depends_on: collectDependsOn(dependsList),
      related_work: collectRelatedWork(relatedList),
      isEdit,
      feeLabel,
      proposer_type,
      proposer_org_login,
      proposer_label: youLabel,
      orgHref,
    });
  };

  const validateCurrentStep = (): boolean => {
    clearProposeFieldErrors(form);
    if (currentStep === "basics") {
      const checked = validateBasicsDraft({
        title: readNamedValue(form, "title"),
        proposal_type:
          readNamedValue(form, "proposal_type") === "direct"
            ? "direct"
            : "bounty",
        proposer_type:
          readNamedValue(form, "proposer_type") === "org" ? "org" : "individual",
        proposer_org_login: readNamedValue(form, "proposer_org_login"),
      });
      if (!checked.ok) return showNamedFieldErrors(checked.errors);
      if (coverUploading) {
        const coverField = document
          .querySelector(".cover-field")
          ?.closest(".field") as HTMLElement | null;
        const pick = document.getElementById("propose-cover-pick");
        if (coverField || pick) {
          showWizardMsg("");
          focusControl(
            setControlFieldError(
              pick || coverField,
              "Wait for the cover upload to finish, or remove it.",
            ),
          );
        } else {
          showWizardMsg(
            "Wait for the cover upload to finish, or remove it.",
            "error",
          );
        }
        return false;
      }
      return true;
    }
    if (currentStep === "scope") {
      const checked = validateScopeDraft({
        problem: readNamedValue(form, "problem"),
        deliverable: readNamedValue(form, "deliverable"),
        verification: readNamedValue(form, "verification"),
        out_of_scope: readNamedValue(form, "out_of_scope"),
      });
      if (!checked.ok) return showNamedFieldErrors(checked.errors);
      return true;
    }
    if (currentStep === "funding") {
      const targetRaw = readNamedValue(form, "target_sats");
      const target_sats = targetRaw.length ? Number(targetRaw) : null;
      const targetOk = validateFundingTargetDraft(
        { target_sats },
        CLAIM_FLOOR_SATS,
        { nameClaimFloor: !directBuilder },
      );
      if (!targetOk.ok) return showNamedFieldErrors(targetOk.errors);
      const drafts = collectMilestoneDrafts(milestonesList);
      return showMilestoneValidation(
        validateMilestoneDrafts(
          drafts,
          Number.isFinite(target_sats as number) ? target_sats : null,
        ),
      );
    }
    if (currentStep === "context") {
      const depOk = validateDependsOnDrafts(collectDependsOn(dependsList));
      if (
        !showDepValidation(dependsList, depOk, {
          label: ".dep-label",
          ref: ".dep-ref",
        })
      ) {
        return false;
      }
      const relOk = validateRelatedWorkDrafts(collectRelatedWork(relatedList));
      return showDepValidation(relatedList, relOk, {
        label: ".rel-label",
        url: ".rel-url",
      });
    }
    return true;
  };

  // Clear a field's inline error as soon as the user edits it.
  form.addEventListener("input", (e) => {
    const t = e.target as Element | null;
    if (!t) return;
    clearControlFieldError(t);
    const name = (t as HTMLInputElement).name;
    if (name === "pay_to_address" || name === "lightning_address") syncClaimModeFields();
    schedulePersist();
  });
  form.addEventListener("change", (e) => {
    const t = e.target as Element | null;
    if (!t) return;
    clearControlFieldError(t);
    schedulePersist();
  });
  form.addEventListener("click", (e) => {
    const link = (e.target as Element | null)?.closest("a.tos-doc-link");
    if (link) persistDraft();
  });

  const setWizardStep = (next: ProposeWizardStepId) => {
    currentStep = next;
    const idx = proposeWizardStepIndex(next);
    maxReachedIdx = Math.max(maxReachedIdx, idx);
    const meta = PROPOSE_WIZARD_STEPS[idx];
    stepCountEl.textContent = `Step ${idx + 1} of ${PROPOSE_WIZARD_STEPS.length}`;
    stepTitleEl.textContent = meta.title;
    stepLedeEl.textContent =
      next === "review" ? reviewLede : meta.lede;

    form.querySelectorAll<HTMLElement>("[data-wizard-step]").forEach((panel) => {
      panel.hidden = panel.dataset.wizardStep !== next;
    });

    progressHost.innerHTML = proposeWizardProgressHtml(next);
    const nav = document.getElementById("propose-wizard-nav");
    if (nav) {
      nav.outerHTML = proposeWizardNavHtml({ current: next, isEdit, isBridge, listingFee });
    }
    bindWizardNav();

    // Allow jumping back to any reached step via the progress rail.
    progressHost
      .querySelectorAll<HTMLButtonElement>("[data-goto-step]")
      .forEach((btn) => {
        const id = btn.dataset.gotoStep as ProposeWizardStepId | undefined;
        if (!id) return;
        const targetIdx = proposeWizardStepIndex(id);
        btn.disabled = targetIdx > maxReachedIdx;
        btn.addEventListener("click", () => {
          if (targetIdx > maxReachedIdx) return;
          if (targetIdx > proposeWizardStepIndex(currentStep) && !validateCurrentStep()) {
            return;
          }
          showWizardMsg("");
          setWizardStep(id);
        });
      });

    if (next === "review") {
      refreshReviewSummary();
      if (listingFee) void mountProposeFee();
    }
    clearProposeFieldErrors(form);
    showWizardMsg("");
    persistDraft();
    document
      .querySelector(".propose-wizard-step-meta")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    stepTitleEl.focus({ preventScroll: true });
  };

  const goNext = () => {
    if (!validateCurrentStep()) return;
    const idx = proposeWizardStepIndex(currentStep);
    const next = PROPOSE_WIZARD_STEPS[idx + 1];
    if (!next) return;
    setWizardStep(next.id);
  };

  const goBack = () => {
    const idx = proposeWizardStepIndex(currentStep);
    const prev = PROPOSE_WIZARD_STEPS[idx - 1];
    if (!prev) return;
    showWizardMsg("");
    setWizardStep(prev.id);
  };

  function bindWizardNav(): void {
    document
      .getElementById("propose-wizard-next")
      ?.addEventListener("click", goNext);
    document
      .getElementById("propose-wizard-back")
      ?.addEventListener("click", goBack);
    document
      .getElementById("propose-wizard-skip")
      ?.addEventListener("click", () => {
        // Still validate if the user started filling optional rows.
        if (!validateCurrentStep()) return;
        showWizardMsg("");
        setWizardStep("review");
      });
  }

  bindWizardNav();
  progressHost
    .querySelectorAll<HTMLButtonElement>("[data-goto-step]")
    .forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.gotoStep as ProposeWizardStepId | undefined;
        if (!id || id === currentStep) return;
        const targetIdx = proposeWizardStepIndex(id);
        if (targetIdx > maxReachedIdx) return;
        showWizardMsg("");
        setWizardStep(id);
      });
    });

  const templateSelect = document.getElementById(
    "proposal-template",
  ) as HTMLSelectElement | null;
  templateSelect?.addEventListener("change", () => {
    const template = PROPOSAL_TEMPLATES.find(
      (candidate) => candidate.id === templateSelect.value,
    );
    if (!template) return;
    const overwrite = [
      "title",
      "problem",
      "deliverable",
      "verification",
      "out_of_scope",
    ].some((name) => {
      const input = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
      return Boolean(input?.value.trim());
    }) || Boolean(tagsInput?.getTags().length);
    if (overwrite && !window.confirm("Use this template to replace the draft fields?")) {
      templateSelect.value = "";
      return;
    }
    (form.elements.namedItem("title") as HTMLInputElement).value = template.title;
    (form.elements.namedItem("problem") as HTMLTextAreaElement).value = template.problem;
    (form.elements.namedItem("deliverable") as HTMLTextAreaElement).value = template.deliverable;
    (form.elements.namedItem("verification") as HTMLTextAreaElement).value = template.verification;
    (form.elements.namedItem("out_of_scope") as HTMLTextAreaElement).value = template.out_of_scope;
    tagsInput?.setTags(template.tags);
  });

  const syncEmpty = (list: HTMLElement, empty: HTMLElement | null) => {
    if (!empty) return;
    empty.hidden = list.children.length > 0;
  };

  const readTargetSats = (): number | null => {
    const raw = targetInput?.value.trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };

  const addMilestoneBtn = document.getElementById(
    "add-milestone-btn",
  ) as HTMLButtonElement | null;
  const addDependsBtn = document.getElementById(
    "add-depends-on-btn",
  ) as HTMLButtonElement | null;
  const addRelatedBtn = document.getElementById(
    "add-related-work-btn",
  ) as HTMLButtonElement | null;

  const syncAddButtons = () => {
    const msCount = milestonesList.querySelectorAll(".milestone-editor-row").length;
    if (addMilestoneBtn) {
      addMilestoneBtn.disabled = msCount >= MAX_MILESTONES;
      addMilestoneBtn.title =
        msCount >= MAX_MILESTONES
          ? `Maximum ${MAX_MILESTONES} milestones`
          : "";
    }
    const depCount = dependsList.querySelectorAll(".dep-editor-row").length;
    if (addDependsBtn) {
      addDependsBtn.disabled = depCount >= MAX_DEPENDS_ON;
      addDependsBtn.title =
        depCount >= MAX_DEPENDS_ON
          ? `Maximum ${MAX_DEPENDS_ON} dependencies`
          : "";
    }
    const relCount = relatedList.querySelectorAll(".dep-editor-row").length;
    if (addRelatedBtn) {
      addRelatedBtn.disabled = relCount >= MAX_RELATED_WORK;
      addRelatedBtn.title =
        relCount >= MAX_RELATED_WORK
          ? `Maximum ${MAX_RELATED_WORK} related links`
          : "";
    }
  };

  const refreshMilestoneTotal = () => {
    const drafts = collectMilestoneDrafts(milestonesList);
    const total = milestonesAllocatedTotal(drafts);
    const rowCount = milestonesList.querySelectorAll(
      ".milestone-editor-row",
    ).length;
    if (milestonesTotal) {
      milestonesTotal.textContent = rowCount
        ? `${rowCount} stage${rowCount === 1 ? "" : "s"}${
            drafts.length
              ? ` · ${formatSats(total)} allocated`
              : ""
          }`
        : "";
    }
    if (milestonesHint) {
      const hint = milestonesFundingHint(readTargetSats(), total, drafts.length);
      milestonesHint.hidden = !hint;
      milestonesHint.textContent = hint;
    }
    syncEmpty(milestonesList, milestonesEmpty);
    syncAddButtons();
  };

  const renumberDeps = (list: HTMLElement, label: string) => {
    list.querySelectorAll<HTMLElement>(".dep-editor-row").forEach((row, i) => {
      row.dataset.index = String(i);
      const n = row.querySelector(".milestone-editor-n");
      if (n) n.textContent = `${label} ${i + 1}`;
    });
  };

  // Event delegation so Remove always works for newly added rows.
  milestonesList.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    const btn = t?.closest?.(".remove-milestone");
    if (!btn || !milestonesList.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const row = btn.closest(".milestone-editor-row") as HTMLElement | null;
    if (!row) return;
    removeMilestoneRow(milestonesList, row);
    refreshMilestoneTotal();
  });
  milestonesList.addEventListener("input", () => refreshMilestoneTotal());

  dependsList.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    const btn = t?.closest?.(".remove-dep");
    if (!btn || !dependsList.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    btn.closest(".dep-editor-row")?.remove();
    renumberDeps(dependsList, "Dependency");
    syncEmpty(dependsList, dependsEmpty);
    syncAddButtons();
  });
  dependsList.addEventListener("change", (e) => {
    const t = e.target as HTMLElement | null;
    const row = t?.closest?.(".dep-editor-row") as HTMLElement | null;
    if (row && t?.classList.contains("dep-kind")) syncDependsOnKindUi(row);
  });

  relatedList.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    const btn = t?.closest?.(".remove-dep");
    if (!btn || !relatedList.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    btn.closest(".dep-editor-row")?.remove();
    renumberDeps(relatedList, "Related");
    syncEmpty(relatedList, relatedEmpty);
    syncAddButtons();
  });

  const addMilestone = (draft?: Partial<MilestoneDraft>) => {
    const index = milestonesList.querySelectorAll(".milestone-editor-row").length;
    if (index >= MAX_MILESTONES) {
      msg.hidden = false;
      msg.className = "form-msg error";
      msg.textContent = `At most ${MAX_MILESTONES} milestones.`;
      return;
    }
    milestonesList.insertAdjacentHTML(
      "beforeend",
      milestoneRowHtml(index, draft),
    );
    refreshMilestoneTotal();
  };

  addMilestoneBtn?.addEventListener("click", () => {
    addMilestone();
  });
  targetInput?.addEventListener("input", refreshMilestoneTotal);

  addDependsBtn?.addEventListener("click", () => {
    const index = dependsList.querySelectorAll(".dep-editor-row").length;
    if (index >= MAX_DEPENDS_ON) {
      msg.hidden = false;
      msg.className = "form-msg error";
      msg.textContent = `At most ${MAX_DEPENDS_ON} dependencies.`;
      return;
    }
    dependsList.insertAdjacentHTML("beforeend", dependsOnRowHtml(index));
    syncEmpty(dependsList, dependsEmpty);
    syncAddButtons();
  });

  addRelatedBtn?.addEventListener("click", () => {
    const index = relatedList.querySelectorAll(".dep-editor-row").length;
    if (index >= MAX_RELATED_WORK) {
      msg.hidden = false;
      msg.className = "form-msg error";
      msg.textContent = `At most ${MAX_RELATED_WORK} related links.`;
      return;
    }
    relatedList.insertAdjacentHTML("beforeend", relatedWorkRowHtml(index));
    syncEmpty(relatedList, relatedEmpty);
    syncAddButtons();
  });

  if (prefill?.milestones.length) {
    prefill.milestones.forEach((m, i) => {
      addMilestone({
        id: m.id || `m${i + 1}`,
        deliverable: m.deliverable,
        verification: m.verification,
        out_of_scope: m.out_of_scope,
        allocation_sats: m.allocation_sats,
        deadline: String(m.deadline || "").slice(0, 10),
        dependencies: m.dependencies,
      });
    });
  } else {
    refreshMilestoneTotal();
  }

  if (prefill?.depends_on.length) {
    prefill.depends_on.forEach((d, i) => {
      dependsList.insertAdjacentHTML("beforeend", dependsOnRowHtml(i, d));
      const row = dependsList.lastElementChild as HTMLElement | null;
      if (row) syncDependsOnKindUi(row);
    });
  }
  syncEmpty(dependsList, dependsEmpty);

  if (prefill?.related_work.length) {
    prefill.related_work.forEach((d, i) => {
      relatedList.insertAdjacentHTML("beforeend", relatedWorkRowHtml(i, d));
    });
  }
  syncEmpty(relatedList, relatedEmpty);
  syncAddButtons();

  const setRadio = (name: string, value: string) => {
    form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((el) => {
      el.checked = el.value === value;
    });
  };
  const setNamed = (name: string, value: string) => {
    const el = form.elements.namedItem(name);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.value = value;
    } else if (el instanceof HTMLSelectElement) {
      el.value = value;
    }
  };

  if (savedDraft) {
    setNamed("title", savedDraft.title);
    setRadio("proposer_type", savedDraft.proposer_type);
    setNamed("proposer_org_login", savedDraft.proposer_org_login);
    setRadio("proposal_type", savedDraft.proposal_type);
    setRadio("claim_mode", savedDraft.claim_mode);
    setRadio("claim_window_days", String(savedDraft.claim_window_days));
    setNamed("parent_initiative", savedDraft.parent_initiative);
    setNamed("problem", savedDraft.problem);
    setNamed("deliverable", savedDraft.deliverable);
    setNamed("verification", savedDraft.verification);
    setNamed("out_of_scope", savedDraft.out_of_scope);
    setNamed("notes", savedDraft.notes);
    setNamed("target_sats", savedDraft.target_sats);
    tagsInput?.setTags(savedDraft.tags);
    if (!prefill?.milestones.length && savedDraft.milestones.length) {
      savedDraft.milestones.forEach((m) => addMilestone(m));
    }
    if (!prefill?.depends_on.length && savedDraft.depends_on.length) {
      savedDraft.depends_on.forEach((d, i) => {
        dependsList.insertAdjacentHTML("beforeend", dependsOnRowHtml(i, d));
        const row = dependsList.lastElementChild as HTMLElement | null;
        if (row) syncDependsOnKindUi(row);
      });
    }
    if (!prefill?.related_work.length && savedDraft.related_work.length) {
      savedDraft.related_work.forEach((d, i) => {
        relatedList.insertAdjacentHTML("beforeend", relatedWorkRowHtml(i, d));
      });
    }
    if (savedDraft.fee_txid && feePay) {
      feePay.txidInput.value = savedDraft.fee_txid;
      feePay.setStep("txid");
    }
    syncClaimModeFields();
    syncProposeOrgSlot();
    syncEmpty(dependsList, dependsEmpty);
    syncEmpty(relatedList, relatedEmpty);
    syncAddButtons();
    refreshMilestoneTotal();
    maxReachedIdx = Math.max(
      maxReachedIdx,
      proposeWizardStepIndex(savedDraft.step),
    );
    setWizardStep(savedDraft.step);
  }

  const coverInput = document.getElementById(
    "propose-cover-input",
  ) as HTMLInputElement;
  const coverPicker = document.getElementById("propose-cover-picker")!;
  const coverPreview = document.getElementById("propose-cover-preview")!;
  const coverImg = document.getElementById(
    "propose-cover-img",
  ) as HTMLImageElement;
  const coverStatus = document.getElementById("propose-cover-status")!;
  const coverHint = document.getElementById("propose-cover-hint")!;
  let coverObjectUrl: string | null = null;

  const setHint = (text: string, kind: "" | "error" | "ok" = "") => {
    if (!text) {
      coverHint.hidden = true;
      coverHint.textContent = "";
      coverHint.className = "field-hint";
      return;
    }
    coverHint.hidden = false;
    coverHint.textContent = text;
    coverHint.className =
      kind === "error"
        ? "field-hint error"
        : kind === "ok"
          ? "field-hint ok"
          : "field-hint";
  };

  const setPreviewStatus = (text: string, kind: "" | "busy" | "error" = "") => {
    if (!text) {
      coverStatus.hidden = true;
      coverStatus.textContent = "";
      coverStatus.className = "cover-preview-status";
      return;
    }
    coverStatus.hidden = false;
    coverStatus.textContent = text;
    coverStatus.className = `cover-preview-status${kind ? ` is-${kind}` : ""}`;
  };

  const showPicker = () => {
    coverPicker.hidden = false;
    coverPreview.hidden = true;
  };

  const showPreview = () => {
    coverPicker.hidden = true;
    coverPreview.hidden = false;
  };

  if (coverUrl) {
    coverImg.src = coverUrl;
    coverImg.alt = "Cover";
    showPreview();
  }

  const clearCover = () => {
    coverUrl = null;
    coverUploading = false;
    if (coverObjectUrl) {
      URL.revokeObjectURL(coverObjectUrl);
      coverObjectUrl = null;
    }
    coverImg.removeAttribute("src");
    coverImg.alt = "";
    setPreviewStatus("");
    coverInput.value = "";
    showPicker();
    setHint("");
  };

  const openFilePicker = () => {
    if (coverUploading) return;
    coverInput.click();
  };

  document.getElementById("propose-cover-pick")?.addEventListener("click", openFilePicker);
  document.getElementById("propose-cover-replace")?.addEventListener("click", openFilePicker);
  document.getElementById("propose-cover-clear")?.addEventListener("click", () => {
    if (coverUploading) return;
    clearCover();
  });

  coverInput.addEventListener("change", async () => {
    const file = coverInput.files?.[0];
    if (!file) return;
    const pre = clientCoverPrecheck(file);
    if (pre) {
      clearCover();
      setHint(pre, "error");
      return;
    }
    if (coverObjectUrl) URL.revokeObjectURL(coverObjectUrl);
    coverObjectUrl = URL.createObjectURL(file);
    coverImg.src = coverObjectUrl;
    coverImg.alt = "Cover preview";
    coverUrl = null;
    coverUploading = true;
    showPreview();
    setHint("");
    setPreviewStatus("Uploading…", "busy");
    try {
      const uploaded = await uploadProjectCover(file);
      coverUrl = uploaded.url;
      coverUploading = false;
      setPreviewStatus("");
      setHint("Cover ready.", "ok");
    } catch (err) {
      const e = err as Error & { code?: string };
      coverUploading = false;
      clearCover();
      if (e.code === "MEDIA_DISABLED") {
        setHint("Cover uploads are not enabled yet. Continue without an image.");
        return;
      }
      setHint(e.message, "error");
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy(form)) return;
    if (currentStep !== "review") {
      goNext();
      return;
    }
    if (coverUploading) {
      setWizardStep("basics");
      const pick = document.getElementById("propose-cover-pick");
      focusControl(
        setControlFieldError(
          pick,
          "Wait for the cover upload to finish, or remove it.",
        ),
      );
      return;
    }

    const basics = validateBasicsDraft({
      title: readNamedValue(form, "title"),
      proposal_type:
        readNamedValue(form, "proposal_type") === "direct" ? "direct" : "bounty",
      proposer_type:
        readNamedValue(form, "proposer_type") === "org" ? "org" : "individual",
      proposer_org_login: readNamedValue(form, "proposer_org_login"),
    });
    if (!basics.ok) {
      setWizardStep("basics");
      showNamedFieldErrors(basics.errors);
      return;
    }
    const scope = validateScopeDraft({
      problem: readNamedValue(form, "problem"),
      deliverable: readNamedValue(form, "deliverable"),
      verification: readNamedValue(form, "verification"),
      out_of_scope: readNamedValue(form, "out_of_scope"),
    });
    if (!scope.ok) {
      setWizardStep("scope");
      showNamedFieldErrors(scope.errors);
      return;
    }

    const fd = new FormData(form);
    const targetRaw = fd.get("target_sats");
    const target_sats =
      targetRaw && String(targetRaw).length ? Number(targetRaw) : null;
    const targetOk = validateFundingTargetDraft(
      { target_sats },
      CLAIM_FLOOR_SATS,
      { nameClaimFloor: !directBuilder },
    );
    if (!targetOk.ok) {
      setWizardStep("funding");
      showNamedFieldErrors(targetOk.errors);
      return;
    }
    const drafts = collectMilestoneDrafts(milestonesList);
    const checked = validateMilestoneDrafts(
      drafts,
      Number.isFinite(target_sats as number) ? target_sats : null,
    );
    if (!checked.ok) {
      setWizardStep("funding");
      showMilestoneValidation(checked);
      return;
    }

    const depDrafts = collectDependsOn(dependsList);
    const depOk = validateDependsOnDrafts(depDrafts);
    if (!depOk.ok) {
      setWizardStep("context");
      showDepValidation(dependsList, depOk, {
        label: ".dep-label",
        ref: ".dep-ref",
      });
      return;
    }
    const relDrafts = collectRelatedWork(relatedList);
    const relOk = validateRelatedWorkDrafts(relDrafts);
    if (!relOk.ok) {
      setWizardStep("context");
      showDepValidation(relatedList, relOk, {
        label: ".rel-label",
        url: ".rel-url",
      });
      return;
    }

    const tags = tagsInput?.getTags() || parseTagList(String(fd.get("tags") || ""));
    const proposal_type =
      String(fd.get("proposal_type") || "bounty") === "direct"
        ? ("direct" as const)
        : ("bounty" as const);
    const claim_mode =
      String(fd.get("claim_mode") || "proposer_select") === "first_bonded"
        ? ("first_bonded" as const)
        : ("proposer_select" as const);
    const claim_window_raw = Number(fd.get("claim_window_days") || 7);
    const proposer_type =
      String(fd.get("proposer_type") || "individual") === "org"
        ? ("org" as const)
        : ("individual" as const);
    const proposer_org_login =
      String(fd.get("proposer_org_login") || "").trim() || null;
    const author = {
      title: String(fd.get("title") || ""),
      proposal_type,
      tags,
      parent_initiative: String(fd.get("parent_initiative") || "").trim() || null,
      problem: String(fd.get("problem") || ""),
      deliverable: String(fd.get("deliverable") || ""),
      verification: String(fd.get("verification") || ""),
      out_of_scope: String(fd.get("out_of_scope") || ""),
      target_sats,
      cover_image: coverUrl,
      notes: String(fd.get("notes") || "").trim() || null,
      claim_mode: proposal_type === "bounty" ? claim_mode : undefined,
      claim_window_days:
        proposal_type === "bounty" && claim_mode === "proposer_select"
          ? claimWindowPresets.includes(claim_window_raw)
            ? claim_window_raw
            : 7
          : undefined,
      term_months:
        proposal_type === "direct" && !directBuilder
          ? String(fd.get("term_months") || "").trim()
            ? Number(fd.get("term_months"))
            : null
          : undefined,
      cycle_sats:
        proposal_type === "direct"
          ? String(fd.get("cycle_sats") || "").trim()
            ? Number(fd.get("cycle_sats"))
            : null
          : undefined,
      proposer_type: isEdit ? undefined : proposer_type,
      proposer_org_login:
        isEdit || proposer_type !== "org" ? undefined : proposer_org_login,
      milestones: checked.milestones,
      depends_on: depOk.value,
      related_work: relOk.value,
    };

    if (!isEdit) {
      let feeTxid = "";
      if (listingFee) {
      feeTxid = feePay?.getTxid() || "";
      if (!/^[0-9a-fA-F]{64}$/.test(feeTxid)) {
        feePay?.setStep("txid");
        const txidInput = document.getElementById(
          "propose-fee-txid",
        ) as HTMLInputElement | null;
        showWizardMsg("");
        focusControl(
            setControlFieldError(
            txidInput,
            "Waiting for the fee payment to appear — or paste the txid manually.",
          ) || txidInput,
        );
        if (!txidInput) {
          showWizardMsg(
            "Waiting for the fee payment to appear — or paste the txid manually.",
            "error",
          );
        }
        return;
      }
      }
      const tosAck = (
        document.getElementById("propose-tos-ack") as HTMLInputElement | null
      )?.checked;
      const payToRaw = String(fd.get("pay_to_address") || "").trim();
      if (directBuilder && proposal_type === "direct") {
        const paySig = String(fd.get("pay_to_signature") || "").trim();
        const reservedId = String(fd.get("reserved_proposal_id") || "").trim();
        if (!reservedId) {
          setWizardStep("basics");
          showWizardMsg("Wait for the listing id, then sign the message.", "error");
          return;
        }
        if (!payToRaw || !escrowAddressMatchesNetwork(payToRaw)) {
          setWizardStep("basics");
          const payInput = form.querySelector<HTMLInputElement>(
            'input[name="pay_to_address"]',
          );
          showWizardMsg("");
          focusControl(
            setControlFieldError(
              payInput,
              onchainPaymentsEnabled()
                ? `Enter an on-chain ${bitcoinNetworkLabel()} address. Donors pay it.`
                : `Enter a ${addressHrp()}… address you control. It only signs this listing. Gifts go to your Lightning Address.`,
            ) || payInput,
          );
          return;
        }
        if (!paySig) {
          setWizardStep("basics");
          const sigInput = form.querySelector<HTMLTextAreaElement>(
            'textarea[name="pay_to_signature"]',
          );
          showWizardMsg("");
          focusControl(
            setControlFieldError(
              sigInput,
              "Sign the pay-to message with that address and paste the signature.",
            ) || sigInput,
          );
          return;
        }
        const lnRaw = String(fd.get("lightning_address") || "").trim();
        const lnSig = String(fd.get("lightning_signature") || "").trim();
        if (lightningAddressRequired() && (!lnRaw || !lnSig)) {
          setWizardStep("basics");
          showWizardMsg(
            "Enter a Lightning Address and the signature from the pay-to key.",
            "error",
          );
          return;
        }
        if (lnRaw || lnSig) {
          if (!lnRaw || !isLightningPayoutDestination(lnRaw) || !lnSig) {
            setWizardStep("basics");
            showWizardMsg(
              "Enter a Lightning Address and the signature from the pay-to key, or leave both empty.",
              "error",
            );
            return;
          }
        }
      }
      if (!tosAck) {
        showWizardMsg("Accept the Terms to submit.", "error");
        const box = document.getElementById("propose-tos-ack") as HTMLInputElement | null;
        box?.focus();
        box?.closest(".propose-tos-ack")?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
        return;
      }
      showWizardMsg("Listing project…");
      try {
        const result = await runFormBusy(
          form,
          () =>
            submitProposal({
              ...author,
              tos_ack: true,
              ...(listingFee ? { submission_fee_txid: feeTxid } : {}),
              source_issue: bridgeSource,
              ...(directBuilder && proposal_type === "direct"
                ? {
                    pay_to_address: payToRaw,
                    pay_to_signature: String(fd.get("pay_to_signature") || "").trim(),
                    reserved_proposal_id: String(fd.get("reserved_proposal_id") || "").trim(),
                    ...(String(fd.get("lightning_address") || "").trim()
                      ? {
                          lightning_address: String(fd.get("lightning_address") || "").trim(),
                          lightning_signature: String(fd.get("lightning_signature") || "").trim(),
                        }
                      : {}),
                  }
                : {}),
            }),
          { busyLabel: "Listing project…", stayBusyOnSuccess: true },
        );
        if (!result) return;
        if (!isEdit) clearProposeDraft();
        clearListedProposalsCache();
        showProposeSuccess({
          title: "Submitted for review",
          body: "A reviewer posts the listing. It stays off the public catalog until then.",
          backHref: projectsHref(),
          backLabel: "Browse projects",
        });
      } catch (err) {
        showWizardMsg((err as Error).message, "error");
      }
      return;
    }

    const tosAck = (
      document.getElementById("propose-tos-ack") as HTMLInputElement | null
    )?.checked;
    if (!tosAck) {
      showWizardMsg("Accept the Terms to amend.", "error");
      const box = document.getElementById("propose-tos-ack") as HTMLInputElement | null;
      box?.focus();
      box?.closest(".propose-tos-ack")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    showWizardMsg("Saving amend…");
    try {
      const result = await runFormBusy(
        form,
        () =>
          updateProposal({
            ...author,
            tos_ack: true,
            proposal_path: prefill!.path,
          }),
        { busyLabel: "Saving amend…", stayBusyOnSuccess: true },
      );
      if (!result) return;
      clearListedProposalsCache();
      showProposeSuccess({
        title: "Amend saved",
        body: "The listing is updated. Lifecycle fields stay intact.",
        backHref: proposalHref(
          result.path || prefill!.path,
          result.id || prefill!.id,
        ),
        backLabel: "Back to project",
      });
    } catch (err) {
      showWizardMsg((err as Error).message, "error");
    }
  });
}

function showProposeSuccess(opts: {
  title: string;
  body: string;
  prUrl?: string;
  backHref: string;
  backLabel: string;
}): void {
  const section = document.querySelector(".propose-page");
  if (!section) return;
  const prHref = safeHrefAttr(opts.prUrl);
  const pr = prHref
    ? `<p class="propose-success-pr"><a href="${prHref}" target="_blank" rel="noreferrer">${escapeHtml(opts.prUrl!)}</a></p>`
    : "";
  section.innerHTML = `
    <div class="empty-state">
      <div class="empty-state-inner">
        <p class="empty-state-title">${escapeHtml(opts.title)}</p>
        <p class="empty-state-body">${escapeHtml(opts.body)}</p>
        ${pr}
        <p class="propose-success-actions">
          <a class="btn" href="${opts.backHref}">${escapeHtml(opts.backLabel)}</a>
          <a class="btn ghost" href="${href("/propose")}">Start another</a>
        </p>
      </div>
    </div>
  `;
}
