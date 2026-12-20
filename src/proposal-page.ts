import {
  fetchWatches,
  isOpenToClaim,
} from "./builder";
import { bindBuilderPanel, builderPanelHtml } from "./builder-panel";
import {
  authFetch,
  markNotificationsForProposalRead,
  profilePath,
  updateNavUnreadBadge,
  type AuthUser,
} from "./auth";
import {
  CLAIM_FLOOR_SATS,
  WORKERS_API,
  escrowAddressMatchesNetwork,
  isFundableStatus,
  isDonateChromeStatus,
} from "./config";
import { promptText } from "./confirm-modal";
import { findListedProposalById, proposalFromMarkdown } from "./github";
import { btnWithIcon } from "./icons";
import { isSharedEscrow } from "./escrow-shared";
import { listingPaysBuilder } from "./listing-route";
import { addressBalanceSats, balanceAddressFor } from "./mempool";
import { sharedEscrowPendingHtml } from "./proposal-funding-bar";
import { renderMarkdown } from "./markdown";
import { bindRefundSign } from "./refund-sign";
import {
  openSignedRefund,
  REFUND_REQUIRES_SIGNATURE,
  REFUND_SIGNATURE_COPY,
  rowNeedsSignature,
  signatureLineHtml,
} from "./refund-needs-signature";
import {
  bindDonateModal,
  mountDonateChromeWhenEscrowKnown,
  setDonateChromeContext,
  updateProposalFundingBar,
  bindProposalCopyButtons,
  bindShareButtons,
  donateMobileCtaHtml,
  donateTriggerHtml,
  shareSlotHtml,
  ballotPanelHtml,
  canEditProposal,
  deliverableChipHtml,
  funderConcentrationLine,
  metaChipsHtml,
  milestonesHtml,
  onChainPanelHtml,
  proposalReceiveAddress,
  structuredFundingPanelHtml,
  bindStructuredFunding,
  proposalContextHtml,
  directGiftMeterHtml,
  proposalFundingBarHtml,
  proposalLifecycleBannersHtml,
  proposalStepperHtml,
  proposerBylineHtml,
  refundRegisterHtml,
  sectionBodyHtml,
  projectOutcomeHtml,
  statusPillHtml,
  userMatchesProposer,
  beginDonateProject,
  donateResultIsCurrent,
  noteDonateProject,
} from "./proposal-ui";
import {
  isCatalogEscrowHidden,
  isClaimViewDonateAllowed,
  resolveNextAction,
} from "./next-action";
import {
  bindListingReportControl,
  listingReportControlHtml,
} from "./report-panel";
import {
  bindRebuttalPanel,
  bindReviewPanel,
  aiReviewCardHtml,
  rebuttalPanelHtml,
  reviewPanelHtml,
} from "./review-panel";
import type { Proposal } from "./types";
import { safeCoverImageUrl } from "./media";
import { hydrateAvatarSlots } from "./profile-avatars";
import { bindMakerUpdates, makerUpdatesHtml, proposalGlanceHtml } from "./maker-updates";
import {
  bindProposalEngagement,
  commentsHtml,
  discussionClosedForStatus,
  funderCountText,
  funderCreditHtml,
  funderSummary,
  type PublicContribution,
} from "./proposal-engagement";
import { fetchReviewerMe } from "./reviewers";
import {
  applySeo,
  campaignsHref,
  href,
  orgHref,
  projectsHref,
  proposalHref,
  proposalJsonLd,
  seoForRoute,
} from "./router";
import {
  escapeHtml,
  formatDate,
  formatSats,
  linkifyText,
  pluralUnit,
  proposalStablePath,
} from "./util";
import { recordProposalView } from "./views";

export type ProposalShell = (inner: string) => string;

/** Finished on-chain: review chrome from the run-up no longer applies. */
export function isFinishedStatus(status: string): boolean {
  const s = String(status || "").toLowerCase();
  return s === "completed" || s === "bounty_settled";
}

/** Nothing raised (0 or unknown balance): a past date reads "Planned date passed", not overdue. */
export function hideMilestoneOverdue(balance: number | null | undefined): boolean {
  return !(typeof balance === "number" && balance > 0);
}

/**
 * Breadcrumb names the listing the nav names: "Bounties" or "Campaigns"
 * (never a third word for the same page).
 */
export function breadcrumbListingHtml(p: { proposal_type?: string | null }): string {
  const direct = String(p.proposal_type || "bounty").toLowerCase() === "direct";
  return direct
    ? `<li><a href="${campaignsHref()}">Campaigns</a></li>`
    : `<li><a href="${projectsHref()}">Bounties</a></li>`;
}

export function missingProposalHtml(id: string): string {
  return `<section class="wrap-wide detail">
    <a class="back-link" href="${projectsHref()}">← Bounties</a>
    <div class="empty-state">
      <div class="empty-state-inner">
        <h1 class="empty-state-title">Project not found</h1>
        <p class="empty-state-body">No listing for <span class="mono">${escapeHtml(id)}</span>.</p>
        <p><a class="btn ghost" href="${projectsHref()}">Browse projects</a></p>
      </div>
    </div>
  </section>`;
}

export function renderMissingProposal(shell: ProposalShell, id: string): void {
  applySeo({
    title: "Project not found",
    description: "This Plebly project could not be found.",
    path: `/p/${encodeURIComponent(id)}`,
    noindex: true,
  });
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = shell(missingProposalHtml(id));
}

function bindRefundAndBallot(
  root: ParentNode,
  match: Proposal,
  user: AuthUser | null = null,
): void {
  const api = WORKERS_API.replace(/\/$/, "");

  const loadRefundStatus = async () => {
    if (!match.id) return;
    const statusEl = root.querySelector<HTMLElement>("#refund-status");
    const bodyEl = root.querySelector<HTMLElement>("#refund-status-body");
    const listEl = root.querySelector<HTMLElement>("#refund-status-list");
    const formEl = root.querySelector<HTMLElement>("#refund-register-form");
    if (!statusEl || !bodyEl || !listEl) return;
    try {
      const res = await authFetch(
        `${api}/refunds/status/${encodeURIComponent(match.id)}`,
      );
      if (res.status === 401) {
        statusEl.hidden = false;
        bodyEl.textContent =
          "Sign in to see whether your contributions still need a refund address.";
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        linked: boolean;
        needs_address: number;
        registered: number;
        paid: number;
        addresses_frozen?: boolean;
        contributions: {
          txid: string;
          vout: number;
          swap_id?: string | null;
          rail?: string;
          amount_sats: number;
          status: string;
          refund_address?: string | null;
          refund_txid?: string | null;
          /** Payout skips this row until it's bound by signature. */
          refund_needs_signature?: boolean;
        }[];
      };
      const rows = Array.isArray(data.contributions) ? data.contributions : [];
      // A row that needs a signature is not "registered", whatever its status says.
      const needsSignature = rows.filter(rowNeedsSignature);
      const registeredCount = Math.max(
        0,
        (data.registered || 0) -
          needsSignature.filter((r) => r.status === "registered").length,
      );
      statusEl.hidden = false;
      if (!data.linked) {
        bodyEl.textContent =
          "No contribution linked to this account yet. Register with your donation receipt below.";
        listEl.innerHTML = "";
        if (formEl) formEl.hidden = false;
        return;
      }
      const parts = [
        data.needs_address ? `${data.needs_address} still need an address` : "",
        registeredCount ? `${registeredCount} registered` : "",
        data.paid ? `${data.paid} paid` : "",
      ].filter(Boolean);
      bodyEl.textContent = data.addresses_frozen
        ? `${parts.join(" · ")}. Address locked for this month’s payout.`
        : `${parts.join(" · ")}.`;
      listEl.innerHTML = rows
        .map((r) => {
          const identity =
            r.rail === "lightning" || r.swap_id
              ? `swap ${escapeHtml((r.swap_id || "").slice(0, 16))}${
                  r.swap_id && r.swap_id.length > 16 ? "…" : ""
                }`
              : `${escapeHtml(r.txid.slice(0, 12))}…:${r.vout}`;
          if (rowNeedsSignature(r)) {
            return `<li class="mono">${identity}<p class="muted refund-needs-signature">${signatureLineHtml(
              REFUND_SIGNATURE_COPY.rowNeedsSignature,
            )}</p></li>`;
          }
          return `<li class="mono">${identity} · ${escapeHtml(r.status)}${
            r.refund_address
              ? ` · ${escapeHtml(r.refund_address.slice(0, 12))}…`
              : ""
          }</li>`;
        })
        .join("");
      if (formEl) {
        formEl.hidden = Boolean(
          data.addresses_frozen ||
            (data.needs_address === 0 &&
              needsSignature.length === 0 &&
              registeredCount + data.paid > 0),
        );
      }
    } catch {
      /* ignore */
    }
  };
  void loadRefundStatus();
  root
    .querySelector("#refund-panel")
    ?.addEventListener("click", (ev) => {
      const link = (ev.target as Element | null)?.closest?.("[data-open-signed-refund]");
      if (link && openSignedRefund(root)) ev.preventDefault();
    });

  const syncRefundRail = () => {
    const rail =
      (
        root.querySelector(
          'input[name="refund_rail"]:checked',
        ) as HTMLInputElement | null
      )?.value || "onchain";
    const onchain = root.querySelector<HTMLElement>("#refund-onchain-fields");
    const ln = root.querySelector<HTMLElement>("#refund-ln-fields");
    if (onchain) onchain.hidden = rail !== "onchain";
    if (ln) ln.hidden = rail !== "lightning";
  };
  bindRefundSign(root, {
    proposalId: match.id,
    status: match.status,
    userId: user?.id ?? null,
    onRegistered: () => void loadRefundStatus(),
    onAuthed: () => location.reload(),
  });
  root.querySelectorAll('input[name="refund_rail"]').forEach((el) => {
    el.addEventListener("change", syncRefundRail);
  });
  syncRefundRail();

  root.querySelector("#refund-submit")?.addEventListener("click", async () => {
    const msg = root.querySelector<HTMLElement>("#refund-msg");
    const rail =
      (
        root.querySelector(
          'input[name="refund_rail"]:checked',
        ) as HTMLInputElement | null
      )?.value || "onchain";
    const txid = (
      root.querySelector("#refund-txid") as HTMLInputElement | null
    )?.value.trim();
    const vout = Number(
      (root.querySelector("#refund-vout") as HTMLInputElement | null)?.value,
    );
    const swap_id = (
      root.querySelector("#refund-swap-id") as HTMLInputElement | null
    )?.value.trim();
    const refund_address = (
      root.querySelector("#refund-address") as HTMLInputElement | null
    )?.value.trim();
    const showRefundMsg = (text: string, cls = "") => {
      if (!msg) return;
      msg.hidden = false;
      msg.className = cls ? `muted ${cls}` : "muted";
      msg.textContent = text;
    };
    if (!match.id || !refund_address) {
      showRefundMsg("Enter a refund address.", "error");
      return;
    }
    if (rail === "onchain") {
      if (!txid) {
        showRefundMsg("Enter the funding txid (and vout).", "error");
        return;
      }
      if (!Number.isInteger(vout) || vout < 0) {
        showRefundMsg("Enter a valid vout (integer ≥ 0).", "error");
        return;
      }
    }
    if (rail === "lightning" && !swap_id) {
      showRefundMsg("Enter the Lightning swap id from your donate receipt.", "error");
      return;
    }
    const registerBody =
      rail === "lightning"
        ? { proposal_id: match.id, swap_id, refund_address }
        : { proposal_id: match.id, txid, vout, refund_address };
    try {
      const res = await authFetch(`${api}/refunds/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(registerBody),
      });
      const body = (await res.json()) as {
        error?: string;
        code?: string;
        package_error?: boolean;
        note?: string;
      };
      if (res.ok || body.package_error) {
        showRefundMsg(
          body.package_error
            ? body.note ||
                "Address saved, but payout setup failed — try Register again."
            : "Refund address registered — track under Account → Funds.",
          body.package_error ? "error" : "",
        );
        void loadRefundStatus();
      } else if (body.code === REFUND_REQUIRES_SIGNATURE) {
        if (msg) {
          msg.hidden = false;
          msg.className = "muted error";
          msg.innerHTML = signatureLineHtml(REFUND_SIGNATURE_COPY.registerNeedsSignature);
        }
        openSignedRefund(root);
      } else {
        showRefundMsg(
          body.note || String(body.error || "failed"),
          "error",
        );
      }
    } catch (e) {
      if (msg) {
        msg.hidden = false;
        msg.textContent = (e as Error).message;
      }
    }
  });

  const panel = root.querySelector<HTMLElement>("#ballot-panel");
  if (!panel || !match.id) return;
  const statusEl = panel.querySelector<HTMLElement>("#ballot-status");
  const actions = panel.querySelector<HTMLElement>("#ballot-actions");
  const bmsg = panel.querySelector<HTMLElement>("#ballot-msg");
  void (async () => {
    try {
      const res = await fetch(
        `${api}/ballots/proposal/${encodeURIComponent(match.id!)}`,
      );
      const data = (await res.json()) as {
        ballot?: { id: string; vote_count: number; closes_at: string } | null;
      };
      if (!data.ballot) {
        if (statusEl) statusEl.textContent = "No open ballot.";
        return;
      }
      if (statusEl) {
        statusEl.textContent = `${pluralUnit(data.ballot.vote_count, "vote", "votes")} · closes ${formatDate(data.ballot.closes_at)}`;
      }
      if (actions) {
        actions.hidden = false;
        actions.querySelectorAll<HTMLButtonElement>("[data-ballot-opt]").forEach(
          (btn) => {
            btn.addEventListener("click", async () => {
              let option = btn.dataset.ballotOpt || "";
              let redirect_target: string | undefined;
              if (option === "redirect") {
                redirect_target =
                  (await promptText({
                    title: "Redirect target",
                    body: "Proposal id to redirect escrow toward (ops/keyholders move funds manually).",
                    placeholder: "proposal-id",
                    confirmLabel: "Vote redirect",
                    validate: (v) =>
                      /^[a-zA-Z0-9._-]{2,80}$/.test(v)
                        ? null
                        : "Enter a valid proposal id.",
                  })) || undefined;
                if (!redirect_target) return;
              }
              const voteRes = await authFetch(
                `${api}/ballots/${encodeURIComponent(data.ballot!.id)}/vote`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ option, redirect_target }),
                },
              );
              const voteBody = await voteRes.json();
              if (bmsg) {
                bmsg.hidden = false;
                bmsg.textContent = voteRes.ok
                  ? "Vote recorded."
                  : String(voteBody.error || "vote failed");
              }
            });
          },
        );
      }
    } catch {
      if (statusEl) statusEl.textContent = "Could not load ballot.";
    }
  })();
}

function stripLeadingTitle(markdown: string): string {
  return markdown.replace(/^#\s+.+\n+/, "").trim();
}

function proposalSectionsHtml(markdown: string): string {
  const md = stripLeadingTitle(markdown);
  const chunks = md.split(/^##\s+/m).filter((c) => c.trim());

  if (chunks.length === 0) {
    return `<section class="proposal-section"><div class="prose-rich">${renderMarkdown(md)}</div></section>`;
  }

  return chunks
    .map((chunk) => {
      const nl = chunk.indexOf("\n");
      const title = (nl === -1 ? chunk : chunk.slice(0, nl)).trim();
      const body = (nl === -1 ? "" : chunk.slice(nl + 1)).trim();
      const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const sectionClass =
        id === "verification"
          ? "proposal-section proposal-section-verify"
          : id === "out-of-scope"
            ? "proposal-section proposal-section-muted"
            : "proposal-section";
      return `<section class="${sectionClass}" id="${escapeHtml(id)}">
        <h2 class="proposal-section-title">${escapeHtml(title)}</h2>
        ${sectionBodyHtml(title, body, renderMarkdown)}
      </section>`;
    })
    .join("");
}

/** Fallback when the listing has no glance text. A direct stamp pays the builder. */
export function proposalFundingDescription(
  proposal: Pick<Proposal, "funding_route" | "escrow_address">,
): string {
  return listingPaysBuilder(proposal)
    ? "Open Bitcoin project. Donors pay the builder's Lightning Address."
    : "Open Bitcoin project. Donors pay its escrow address.";
}

/** Problem, then Deliverable, then the body. Shown in the glance and used for SEO. */
export function proposalGlanceExcerpt(
  proposal: Proposal,
  max = 160,
): string | undefined {
  const sections = ["Problem", "Deliverable"]
    .map((heading) =>
      new RegExp(
        `^##\\s+${heading}\\s*\\n([\\s\\S]*)`,
        "im",
      )
        .exec(proposal.body)?.[1]
        .split(/^##\s+/m)[0],
    )
    .filter((section): section is string => Boolean(section))
    .map((section) => section.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const source = sections.join(" ") || proposal.body;
  return source
    .replace(/^#+\s+.+$/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max) || undefined;
}

export async function renderProposalPage(
  path: string,
  shell: ProposalShell,
  user: AuthUser | null = null,
  onAuthed: () => void = () => undefined,
  preloaded: Proposal | null = null,
): Promise<void> {
  // Another project's Donate modal never carries over (panel, address,
  // watchers), and results still in flight for it are dropped from now on.
  beginDonateProject(path);
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = shell(
    `<section class="wrap-wide detail proposal-page"><p class="loading">Loading…</p></section>`,
  );

  try {
    let match: Proposal;
    if (preloaded && preloaded.path === path) {
      match = preloaded;
    } else {
      const fromWorker =
        (await findListedProposalById(path)) ||
        (await findListedProposalById(path.split("/").pop() || ""));
      if (fromWorker) {
        match = fromWorker;
      } else {
        const res = await fetch(
          `https://raw.githubusercontent.com/Plebly/proposals/main/${path}`,
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        match = proposalFromMarkdown(await res.text(), path);
      }
    }
    noteDonateProject(path, match);
    // A non-string escrow address (bad doc or catalog data) counts as none:
    // no escrow row, and the page still loads.
    if (match.escrow_address != null && typeof match.escrow_address !== "string") {
      match = { ...match, escrow_address: null };
    }
    // Another project page started while this one loaded: never paint it,
    // rewrite the URL, or set its Donate context over the newer page.
    // Recheck after every later await. The URL rewrite and the paint both
    // sit after those awaits, so one early check is not enough.
    const stillHere = () =>
      donateResultIsCurrent(match) || donateResultIsCurrent({ path });
    if (!stillHere()) return;
    if (match.id && WORKERS_API && match.endowment_funded == null) {
      // A cold /endowment (several seconds) must not hold the home skeleton
      // on a project URL. The chip can wait; the listing cannot.
      try {
        const er = await Promise.race([
          fetch(`${WORKERS_API.replace(/\/$/, "")}/endowment`),
          new Promise<undefined>((resolve) => {
            setTimeout(() => resolve(undefined), 800);
          }),
        ]);
        if (er?.ok) {
          const ev = (await er.json()) as { funded_proposal_ids?: string[] };
          const set = new Set(
            (ev.funded_proposal_ids || []).map((id) =>
              id.trim().toLowerCase(),
            ),
          );
          match = {
            ...match,
            endowment_funded: set.has(match.id.trim().toLowerCase()),
          };
        }
      } catch {
        /* ignore */
      }
    }
    if (!stillHere()) return;
    const coverUrl = safeCoverImageUrl(match.cover_image);
    const bodyMd = match.body;
    const sectionsHtml = proposalSectionsHtml(bodyMd);

    const proposalId = match.id;
    let balance: number | undefined = match.balance_sats;
    const balanceAddress = balanceAddressFor(match);
    if (balance == null && balanceAddress) {
      try {
        balance = await Promise.race([
          addressBalanceSats(balanceAddress),
          new Promise<undefined>((resolve) => {
            setTimeout(() => resolve(undefined), 2500);
          }),
        ]);
      } catch {
        /* ignore */
      }
    }

    const seoDescription =
      proposalGlanceExcerpt(match) || proposalFundingDescription(match);
    const seoPath = match.id
      ? proposalStablePath(match.id)
      : `/proposal/${match.path.replace(/^proposals\//, "").replace(/\.md$/, "")}`;

    const byline = proposerBylineHtml(match.proposer, profilePath, {
      proposer_type: match.proposer_type,
      orgHref,
    });
    const listingReportHtml = listingReportControlHtml(
      String(match.status),
      match.path,
      match.id,
    );

    // Donate-blocked by the catalog, or voided/settled by status: no Donate chrome,
    // no ?donate auto-open and no escrow row on first paint.
    const catalogEscrowHidden = isCatalogEscrowHidden(match);
    const receive = proposalReceiveAddress(match);
    const hasReceive = Boolean(receive) && escrowAddressMatchesNetwork(receive);
    const statusOk = isDonateChromeStatus(String(match.status));
    const showDonatePlaceholder = hasReceive && statusOk && !catalogEscrowHidden;
    const wantsDonate =
      showDonatePlaceholder &&
      (/(?:^|[?&])donate(?:=[^&]*)?(?:&|$)/.test(location.search) ||
        /(?:^|[?&])rail=lightning(?:&|$)/.test(location.search));
    const wantsLnRail =
      /(?:^|[?&])(?:rail=lightning|donate=ln)(?:&|$)/.test(location.search);
    const watches = user
      ? await fetchWatches().catch(() => [])
      : [];
    const watching = watches.some(
      (w) =>
        w.proposal_path === match.path ||
        w.proposal_id === match.id ||
        w.proposal_id === path.split("/").pop()?.replace(/\.md$/, ""),
    );
    // Endowment, balance, and the watch list have all settled. A newer page
    // that started during any of them keeps the URL, the title, and #app.
    if (!stillHere()) return;
    if (match.id) {
      const canonical = new URL(proposalHref(match.path, match.id), location.origin);
      if (location.pathname !== canonical.pathname) {
        history.replaceState(
          history.state,
          "",
          `${canonical.pathname}${location.search}${location.hash}`,
        );
      }
    }
    applySeo({
      ...seoForRoute(
        { name: "proposal", id: match.path || path },
        {
          title: match.title,
          description: seoDescription,
          path: match.id ? proposalStablePath(match.id) : undefined,
        },
      ),
      ogType: "article",
      ...(coverUrl ? { image: coverUrl } : {}),
      jsonLd: proposalJsonLd({
        id: match.id,
        title: match.title,
        description: seoDescription,
        path: seoPath,
        status: String(match.status),
        target_sats: match.target_sats,
        balance_sats: balance ?? match.balance_sats,
        cover_image: coverUrl,
      }),
    });
    const coverHtml = coverUrl
      ? `<div class="proposal-cover"><img src="${escapeHtml(coverUrl)}" alt="" decoding="async" /></div>`
      : "";

    const banners = proposalLifecycleBannersHtml(match, balance);

    const canEdit = canEditProposal(
      user,
      match.proposer,
      String(match.status),
      match.proposer_type,
    );
    const status = String(match.status);
    const paysBuilder = listingPaysBuilder(match);
    // Finished projects: no "needs human review" AI box after the fact.
    const showAiCard = Boolean(match.ai_review) && !isFinishedStatus(status);
    const reviewParts = [
      showAiCard && match.ai_review ? aiReviewCardHtml(match.ai_review) : "",
      status === "in_review" &&
      match.id &&
      match.donor_review_status !== "window_open"
        ? reviewPanelHtml(match.id)
        : "",
      status === "rejected" && match.id
        ? rebuttalPanelHtml(match.rebuttal_expires_at, match.rebuttal_reasoning)
        : "",
      !paysBuilder && status === "refunding"
        ? refundRegisterHtml(match.id, Boolean(user))
        : "",
      !paysBuilder &&
      (status === "abandoned_vote" ||
        (status === "underfunded" && (balance ?? 0) > 0))
        ? ballotPanelHtml(match.id)
        : "",
    ]
      .filter(Boolean)
      .join("");
    const reviewJump =
      status === "in_review"
        ? "In review"
        : status === "rejected"
          ? "Rebuttal"
          : !paysBuilder && status === "refunding"
            ? "Refund"
            : !paysBuilder &&
                (status === "abandoned_vote" ||
                  (status === "underfunded" && (balance ?? 0) > 0))
              ? "Donor vote"
              : showAiCard
                ? "Review"
                : "";

    app.innerHTML = shell(`
      <article class="wrap-wide detail proposal-page">
        <nav class="proposal-breadcrumbs" aria-label="Breadcrumb">
          <ol>
            ${breadcrumbListingHtml(match)}
            <li aria-current="page">${escapeHtml(match.title)}</li>
          </ol>
        </nav>
        ${coverHtml}

        <header class="proposal-hero">
          <div class="proposal-hero-top">
            <h1>${escapeHtml(match.title)}</h1>
            ${statusPillHtml(status, paysBuilder)}
          </div>
          ${projectOutcomeHtml(status, null, paysBuilder)}
          <div class="proposal-hero-meta">
            ${byline}
            ${metaChipsHtml(match)}
            ${match.id ? `<span class="proposal-view-count" id="proposal-view-count" hidden aria-live="polite"></span>` : ""}
            ${match.id ? `<span class="funder-concentration" id="funder-concentration" hidden></span>` : ""}
          </div>
        </header>

        ${
          paysBuilder
            ? directGiftMeterHtml(balance, match.target_sats, "detail")
            : match.escrow_address
              ? (sharedEscrowPendingHtml({ ...match, balance_sats: balance }, "detail") ??
                proposalFundingBarHtml(
                  balance,
                  CLAIM_FLOOR_SATS,
                  match.target_sats,
                  match.milestones,
                  {
                    status: match.status,
                    claimer: match.claimer,
                    proposal_type: match.proposal_type,
                  },
                ))
              : ""
        }

        ${proposalStepperHtml(match)}
        ${banners ? `<div class="proposal-banners">${banners}</div>` : ""}

        <div class="proposal-layout">
          <div class="proposal-main">
            ${proposalGlanceHtml(proposalGlanceExcerpt(match, 240))}
            <div class="proposal-sections">${sectionsHtml}</div>
            ${milestonesHtml(match.milestones, Date.now(), {
              hideOverdue: isFinishedStatus(status),
              unraised: hideMilestoneOverdue(balance),
            })}
            ${
              match.parent_initiative
                ? `<section class="proposal-context" aria-labelledby="commons-heading">
                    <h2 id="commons-heading" class="proposal-block-title">Commons</h2>
                    <p class="proposal-block-lede">Parent initiative</p>
                    <p>${linkifyText(match.parent_initiative)}</p>
                  </section>`
                : ""
            }
            ${proposalContextHtml(match.depends_on || [], match.related_work || [])}
            ${structuredFundingPanelHtml(match)}
            <section class="proposal-review" id="proposal-review"${reviewParts ? "" : " hidden"}>
              <h2 class="proposal-block-title">Review</h2>
              ${reviewParts}
            </section>
            ${makerUpdatesHtml(match.id)}
            ${funderCreditHtml(match.id)}
            ${commentsHtml(match.id, Boolean(user), {
              discussionClosed: discussionClosedForStatus(status),
            })}
          </div>

          <aside class="proposal-sidebar">
            <div class="proposal-actions">
              <div id="next-card" class="next-card">
              ${builderPanelHtml({ ...match, balance_sats: balance }, balance, watching, user)}
              </div>
              ${
                showDonatePlaceholder
                  ? `<div class="proposal-donate-slot" id="donate-slot-pending" hidden>
                      <p class="muted donate-loading" id="donate-loading">Checking donation status…</p>
                      <p class="muted donate-error" id="donate-error" hidden>Donate unavailable right now. <button type="button" class="btn ghost donate-retry" id="donate-retry">Retry</button></p>
                    </div>`
                  : ""
              }
              ${shareSlotHtml(match.title, match.path, match.id)}
            </div>
            <nav class="proposal-side-links" aria-label="On this page">
              <a class="proposal-side-link" id="funding-side-link" href="#structured-funding" hidden>How this pays out</a>
              <a class="proposal-side-link" id="maker-updates-side-link" href="#maker-updates"${match.id ? "" : " hidden"}>Updates</a>
              <a class="proposal-side-link" id="review-side-link" href="#proposal-review"${reviewJump ? "" : " hidden"}>${escapeHtml(reviewJump || "Review")}</a>
            </nav>
            ${deliverableChipHtml(match.deliverable_url)}
            ${
              canEdit || listingReportHtml
                ? `<div class="proposal-sidebar-actions">
                    ${
                      canEdit
                        ? `<a class="btn ghost proposal-sidebar-btn" href="${href("/propose", `?edit=${encodeURIComponent(match.path)}`)}">${btnWithIcon("pen-to-square", "Edit project")}</a>`
                        : ""
                    }
                    ${listingReportHtml}
                  </div>`
                : ""
            }
            ${onChainPanelHtml(match, {
              hideEscrow: showDonatePlaceholder || catalogEscrowHidden,
            })}
          </aside>
        </div>
        ${showDonatePlaceholder ? `<div id="mobile-cta-slot" hidden></div>` : ""}
      </article>
    `);

    bindProposalCopyButtons(app);
    if (match.id) bindStructuredFunding(app, match.id, match.structured_state);
    bindShareButtons(app);
    let reloadEngagement: (() => Promise<void>) | null = null;
    // Register Donate click context immediately (even without markdown escrow)
    // so first-paint CTAs work before bindBuilderPanel fills claimStatusPromise.
    const donatePanelOpts = {
      address: receive,
      direct: paysBuilder,
      proposalId: match.id,
      proposalPath: match.path,
      proposalTitle: match.title,
      signedIn: Boolean(user),
      initialBalance: balance ?? null,
      escrowShared: isSharedEscrow(match),
      claimFloorSats: CLAIM_FLOOR_SATS,
      targetSats: match.target_sats,
      creditPrefs: user?.funder_credit
        ? {
            public_credit: user.funder_credit.public_credit !== false,
            anonymous: user.funder_credit.public_credit === false,
            show_amount: Boolean(user.funder_credit.show_amount),
          }
        : null,
      onAuthed,
      onCreditLinked: () => {
        void reloadEngagement?.();
      },
      onBalanceUpdate: (next: number) => {
        const fundingCtx = {
          status: match.status,
          claimer: match.claimer,
          proposal_type: match.proposal_type,
        };
        updateProposalFundingBar(
          app,
          next,
          CLAIM_FLOOR_SATS,
          match.target_sats,
          match.milestones,
          fundingCtx,
          // Own-address read on a non-shared row may replace the unknown line.
          { recoverUnknown: balanceAddressFor(match) != null },
        );
        const needEl = app.querySelector(".builder-status.muted");
        if (
          needEl &&
          /more to open for builders/i.test(needEl.textContent || "")
        ) {
          const need = Math.max(0, CLAIM_FLOOR_SATS - next);
          const open = isOpenToClaim(
            { ...match, balance_sats: next },
            CLAIM_FLOOR_SATS,
          );
          needEl.textContent =
            need > 0
              ? `Needs ${formatSats(need)} more to open for builders.`
              : open
                ? "Open for builders. Refresh if Apply does not appear."
                : "Applications closed.";
        }
      },
    };
    setDonateChromeContext({
      root: app,
      proposal: match,
      panelOpts: donatePanelOpts,
      wantsDonateOpen: wantsDonate,
      wantsLnRail,
    });
    // Claim-view-first: ?donate deep link and modal mount ONLY from builder-panel
    // after isClaimViewDonateAllowed(status) passes and catalog isn't blocking.
    // Just bind the click handler here; the actual open waits for claim check.
    bindDonateModal(document, {
      rail: wantsLnRail ? "lightning" : undefined,
    });
    // Do NOT mount donate chrome here — builder-panel will mount after claim check passes.
    const donateReady = Promise.resolve(false);
    // Comments must not wait on builder/claim network (placeholder is already
    // "Loading comments…" in the HTML). Start engagement alongside builder work.
    const reviewerMePromise = user
      ? fetchReviewerMe().catch(() => null)
      : Promise.resolve(null);
    if (match.id) {
      void bindMakerUpdates(app, match.id).catch(() => undefined);
    }
    const engagementReady = (async () => {
      // Prefer moderation flags when reviewer/me returns quickly; never stall comments.
      const reviewerMe = await Promise.race([
        reviewerMePromise,
        new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), 400);
        }),
      ]);
      return bindProposalEngagement(app, Boolean(user), onAuthed, {
        user,
        canModerate: Boolean(reviewerMe?.active),
        proposalId: match.id,
        discussionClosed: discussionClosedForStatus(status),
      });
    })().catch(() => {
      const el = app.querySelector<HTMLElement>("#proposal-comment-list");
      if (el && /Loading comments/i.test(el.textContent || "")) {
        el.innerHTML = `<p class="muted">Could not load comments right now.</p>`;
      }
      return async () => undefined;
    });
    await Promise.all([
      bindBuilderPanel(app, {
        proposal: { ...match, balance_sats: balance },
        balance,
        user,
        watching,
        initialStatus: null,
      }),
      donateReady,
    ]);
    bindRefundAndBallot(app, match, user);
    const reviewerMe = await reviewerMePromise;
    await bindListingReportControl(app, {
      proposalId: match.id,
      proposalPath: match.path,
      status,
      user,
      reviewerMe,
      onAuthed,
    });
    reloadEngagement = await engagementReady;
    void hydrateAvatarSlots(app);
    if (user && (match.id || match.path)) {
      void markNotificationsForProposalRead({
        proposalId: match.id,
        proposalPath: match.path,
      })
        .then((remaining) => updateNavUnreadBadge(remaining))
        .catch(() => {
          /* non-blocking */
        });
    }
    if (match.id) {
      void recordProposalView(match.id).then((count) => {
        const el = app.querySelector("#proposal-view-count");
        if (el instanceof HTMLElement && count != null) {
          el.hidden = false;
          el.textContent = `Views: ${count.toLocaleString()}`;
        }
      });
      void fetch(
        `${WORKERS_API.replace(/\/$/, "")}/contributions/${encodeURIComponent(match.id)}`,
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: {
          concentration?: {
            top_share_bps?: number;
            unattributed_bps?: number;
            funder_count?: number;
            top_name?: string;
          };
          contributions?: PublicContribution[];
        } | null) => {
          const el = app.querySelector("#funder-concentration");
          const c = data?.concentration;
          // Same count as the Funders list (one source per page).
          const list = Array.isArray(data?.contributions) ? data.contributions : null;
          const line = c
            ? funderConcentrationLine(c, list ? funderCountText(funderSummary(list)) : undefined)
            : "";
          if (!(el instanceof HTMLElement) || !line) return;
          el.hidden = false;
          el.textContent = line;
        })
        .catch(() => undefined);
    }
    if (String(match.status) === "in_review" && match.id) {
      const panel = app.querySelector<HTMLElement>("#review-panel");
      // bindBuilderPanel → syncHybridReviewUi usually already painted the
      // decision. Re-binding signed-in C races fetchReviewerMe and used to
      // overwrite a good Challenge AI paint — only bind if still unloaded.
      if (!panel?.dataset.reviewDecisionId) {
        const isDirect =
          String(match.proposal_type || "bounty").toLowerCase() === "direct";
        const isFulfiller = isDirect
          ? userMatchesProposer(user, match.proposer, match.proposer_type)
          : Boolean(
              user &&
                match.claimer &&
                (match.claimer === user.username ||
                  match.claimer === user.github ||
                  match.claimer === user.x ||
                  match.claimer === user.id),
            );
        await bindReviewPanel(app, {
          proposalId: match.id,
          user,
          isFulfiller,
          claimCtx: {
            state: match.status ?? null,
            status: match.status ?? null,
            donorReviewStatus: match.donor_review_status ?? null,
            listingStatus: match.status ?? null,
          },
        });
      }
    }
    if (String(match.status) === "rejected" && match.id) {
      const isDirect =
        String(match.proposal_type || "bounty").toLowerCase() === "direct";
      const isFulfiller = isDirect
        ? userMatchesProposer(user, match.proposer, match.proposer_type)
        : Boolean(
            user &&
              match.claimer &&
              (match.claimer === user.username ||
                match.claimer === user.github ||
                match.claimer === user.x ||
                match.claimer === user.id),
          );
      await bindRebuttalPanel(app, {
        proposalId: match.id,
        proposalPath: match.path,
        user,
        isFulfiller,
        expiresAt: match.rebuttal_expires_at,
      });
    }
  } catch (e) {
    // Another project page started while this one loaded: leave it alone.
    if (!donateResultIsCurrent({ path })) return;
    app.innerHTML = shell(`
      <section class="wrap-wide detail proposal-page">
        <a class="back-link" href="${projectsHref()}">← Bounties</a>
        <div class="empty-state">
          <div class="empty-state-inner">
            <p class="empty-state-title">Could not load proposal</p>
            <p class="empty-state-body">${escapeHtml((e as Error).message)}</p>
            <p><a class="btn ghost" href="${projectsHref()}">Browse projects</a></p>
          </div>
        </div>
      </section>
    `);
  }
}
