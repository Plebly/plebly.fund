import {
  addWatch,
  claimFloorShortfall,
  fetchWanted,
  fetchWatchMetaBatch,
  fetchWatches,
  isDirectProposal,
  isNearFloor,
  isOpenToClaim,
  isTakenStatus,
  removeWatch,
  watchStorageId,
} from "./builder";
import { isKnownProposalStatus } from "./types";
import { isCatalogDonateBlocked } from "./next-action";
import { CLAIM_FLOOR_SATS, WORKERS_API, isFundableStatus, lightningUiAllowed, mempoolWeb, signetOnlyMode } from "./config";
import { directGiftMeterHtml, sharedEscrowPendingHtml } from "./proposal-funding-bar";
import { escrowListingsOn } from "./funding-route";
import { listingPaysBuilder } from "./listing-route";
import { loadListedProposals } from "./github";
import { fetchLightningStatus } from "./lightning";
import { safeCoverImageUrl } from "./media";
import { addressBalanceSats, balanceAddressFor } from "./mempool";
import { claimModeChipHtml, refreshClaimModeChips } from "./claim-mode-ui";
import { bindDonationsLive } from "./donations-live";
import {
  endowmentBalanceView,
  type EndowmentBalanceView,
} from "./endowment-balance";
import {
  fundingBarTrackHtml,
  fundingTargetSats,
  isPastFundingTarget,
  statusLabel,
  statusPillHtml,
} from "./proposal-ui";
import { balanceUnavailableHtml, isKnownBalance } from "./proposal-funding-bar";
import { isSignet, signetHeroNoteHtml } from "./signet";
import type { Proposal } from "./types";
import { projectCardProposerHtml } from "./github-orgs-client";
import { bindLoginHandlers, loginChoicesHtml } from "./auth";
import {
  href,
  orgHref,
  profileHref,
  projectsHref,
  proposalHref,
} from "./router";
import { hydrateAvatarSlots, orgAvatarSlotHtml } from "./profile-avatars";
import { wantedEmptyHtml, wantedRowHtml } from "./wanted-page";
import { escapeHtml, formatSats, timeAgoHtml } from "./util";
import { fetchProposalViewsBatch } from "./views";
import { bindActivityStrip } from "./activity";
import { bindMakerUpdateRail, fetchLatestUpdates, type CardUpdate } from "./maker-updates";

export type HomeShell = (inner: string) => string;

/** Public landing copy — kept short so listings stay first. */
export function landingMarketingHtml(): string {
  return `${landingHeroHtml()}${howItWorksHtml()}${bottomCtaHtml()}`;
}

export function partitionListings(proposals: Proposal[]): {
  bounties: Proposal[];
  campaigns: Proposal[];
} {
  const bounties: Proposal[] = [];
  const campaigns: Proposal[] = [];
  for (const p of proposals) {
    if (isDirectProposal(p)) campaigns.push(p);
    else bounties.push(p);
  }
  return { bounties, campaigns };
}

/** Hide the featured rail when it would just repeat the bounty list. */
export function featuredDuplicatesOpenList(
  featured: Proposal[],
  openBounties: Proposal[],
): boolean {
  if (featured.length === 0) return true;
  if (openBounties.length <= featured.length) return true;
  const featuredIds = new Set(featured.map((p) => p.id).filter(Boolean));
  const listedIds = openBounties.map((p) => p.id).filter(Boolean);
  return (
    featuredIds.size === listedIds.length &&
    listedIds.every((id) => featuredIds.has(id))
  );
}

/** Shown when the catalog marks any listing escrow_shared (workers#50). */
export function sharedEscrowNoteHtml(proposals: Proposal[]): string {
  if (!proposals.some((p) => p.escrow_shared === true)) return "";
  return `<p class="shared-escrow-note">These test listings share one escrow address. Each balance counts only that listing's own confirmed funding, so a block explorer will show a higher total for the address.</p>`;
}

type SortKey = "funded" | "newest" | "floor" | "updated";
type ClaimFilter = "all" | "open" | "near" | "taken";
type TypeFilter = "all" | "bounty" | "direct";
type SizeFilter = "all" | "below-floor" | "at-floor" | "overfunded";
type WindowFilter = "all" | "soon" | "ended";

function networkBadgeHtml(): string {
  const signet = isSignet();
  const label = !signet ? "Mainnet" : signetOnlyMode() ? "Signet · test coins" : "Real Lightning";
  return `<span class="network-badge ${signet && signetOnlyMode() ? "network-badge-test" : ""}">${label}</span>`;
}

function cardPaysBuilder(p: Proposal): boolean {
  return listingPaysBuilder(p);
}

function excerptFromBody(body: string, paysBuilder: boolean, max = 140): string {
  const text = body
    .replace(/^#+\s+.+$/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`>#-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) {
    return paysBuilder
      ? "Open project. Donors pay the builder's Lightning Address."
      : "Open project. Donors pay its escrow address.";
  }
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function landingHeroHtml(): string {
  return `<section class="landing-hero">
    <div class="landing-hero-bg" aria-hidden="true"></div>
    <div class="wrap-wide landing-hero-inner">
      ${networkBadgeHtml()}
      <h1 class="landing-brand">Plebly</h1>
      <p class="landing-title">Fund Bitcoin work in public.</p>
      <ul class="landing-facts">
        <li>Pay the builder</li>
        <li>Bounties &amp; campaigns</li>
        <li>Public listings</li>
      </ul>
      ${signetHeroNoteHtml()}
      <div class="landing-cta-row">
        <a class="btn landing-btn" href="${projectsHref()}">Browse</a>
        <a class="landing-cta-secondary" href="${href("/propose")}">Start a project</a>
      </div>
    </div>
  </section>`;
}

type EndowmentTeaser = {
  configured: boolean;
  balance: EndowmentBalanceView;
};

async function fetchEndowmentTeaser(): Promise<EndowmentTeaser | null> {
  if (!WORKERS_API) return null;
  try {
    const res = await fetch(`${WORKERS_API.replace(/\/$/, "")}/endowment`);
    if (!res.ok) return null;
    const body = (await res.json()) as Record<string, unknown>;
    // Never display_balance_sats: missing balance_shared_with_escrow is unknown.
    return {
      configured: Boolean(body.configured),
      balance: endowmentBalanceView(body),
    };
  } catch {
    return null;
  }
}

/** One quiet line on the home page. The endowment is a proposal, not a live fund. */
export function endowmentStripHtml(_teaser: EndowmentTeaser | null): string {
  return `<p class="wrap-wide endowment-note"><a href="${href("/endowment")}">Proposed endowment</a> <span class="muted">A shared pool that would gift popular projects. Not open yet.</span></p>`;
}

function howItWorksHtml(): string {
  const steps = escrowListingsOn()
    ? [
        { title: "List", body: "a bounty or campaign" },
        { title: "Award", body: "a builder, or name an address" },
        { title: "Donate", body: "to that address" },
        { title: "Pay", body: "the builder" },
      ]
    : [
        { title: "List", body: "a bounty or campaign" },
        { title: "Name", body: signetOnlyMode() ? "the builder's address" : "a Lightning Address" },
        { title: "Pay", body: "the builder" },
      ];
  return `<section class="landing-how landing-how-compact" aria-label="How it works">
    <div class="wrap-wide">
      <ol class="how-inline">${steps
        .map(
          (s) => `<li><strong>${escapeHtml(s.title)}</strong> ${escapeHtml(s.body)}</li>`,
        )
        .join("")}</ol>
      <p class="landing-how-note">${
        escrowListingsOn()
          ? "Funders get a window to flag the work, and reviewers vote only if it's flagged. Payment goes out monthly."
          : "Funders get a window to flag the work, and reviewers vote only if it's flagged. Donors pay the builder."
      }</p>
    </div>
  </section>`;
}

export function gapTickerHtml(
  proposals: Proposal[],
  floor = CLAIM_FLOOR_SATS,
): string {
  const { shortfallSats, projectCount, fundedTowardFloor } = claimFloorShortfall(
    proposals,
    floor,
  );
  if (projectCount === 0) {
    return `<section class="wrap-wide gap-ticker gap-ticker-met">
      <div>
        <span class="gap-ticker-label">Ready for builders</span>
        <span class="gap-ticker-note">Open bounties have enough to apply</span>
        <strong>Browse and apply</strong>
      </div>
      <a href="${projectsHref()}">Browse projects →</a>
    </section>`;
  }
  const capacity = fundedTowardFloor + shortfallSats;
  const percent = Math.min(
    100,
    Math.round((fundedTowardFloor / Math.max(1, capacity)) * 100),
  );
  const note =
    projectCount === 1
      ? `1 project still needs funding before applications open`
      : `${projectCount} projects still need funding before applications open`;
  return `<section class="wrap-wide gap-ticker">
    <div>
      <span class="gap-ticker-label">Need funding</span>
      <span class="gap-ticker-note">${escapeHtml(note)}</span>
      <strong>${escapeHtml(formatSats(shortfallSats))} <span>to open</span></strong>
    </div>
    <div class="gap-ticker-meter" role="progressbar" aria-label="Funding progress toward opening for builders" aria-valuemin="0" aria-valuemax="${capacity}" aria-valuenow="${fundedTowardFloor}"><span style="width: ${percent}%"></span></div>
    <a href="${projectsHref("?size=below-floor")}">Fund these projects →</a>
  </section>`;
}

function discoverToolbarHtml(count: number): string {
  return `<div class="discover-toolbar">
    <div class="discover-toolbar-left">
      <h2 id="projects-heading">Bounties</h2>
      <p class="projects-sub"><span id="project-count">${count}</span> live</p>
    </div>
    <div class="discover-controls">
      <label class="discover-search">
        <span class="sr-only">Search projects</span>
        <input id="project-search" type="search" placeholder="Search projects…" autocomplete="off" />
      </label>
      <label class="discover-sort">
        <span class="sr-only">Sort</span>
        <select id="project-sort">
          <option value="funded">Most funded</option>
          <option value="newest">Newest</option>
          <option value="updated">Recently updated</option>
          ${escrowListingsOn() ? `<option value="floor">Closest to opening</option>` : ""}
        </select>
      </label>
      <details class="discover-more">
        <summary>More filters</summary>
        <div class="discover-more-controls">
          <label class="discover-filter">
            <span class="sr-only">Filter by tag</span>
            <select id="project-tag-filter">
              <option value="">All tags</option>
            </select>
          </label>
          <label class="discover-filter">
            <span class="sr-only">Filter by status</span>
            <select id="project-status-filter">
              <option value="">All statuses</option>
            </select>
          </label>
          <label class="discover-filter">
            <span class="sr-only">Filter by funding size</span>
            <select id="project-size-filter">
              <option value="all">Any funding</option>
              ${
                escrowListingsOn()
                  ? `<option value="below-floor">Not yet open</option>
              <option value="at-floor">Open for builders</option>`
                  : ""
              }
              <option value="overfunded">Overfunded</option>
            </select>
          </label>
          <label class="discover-filter">
            <span class="sr-only">Filter by time remaining</span>
            <select id="project-window-filter">
              <option value="all">Any window</option>
              <option value="soon">≤30 days left</option>
              <option value="ended">Window ended</option>
            </select>
          </label>
          <div class="builder-filters" aria-label="Claim and type filters">
            <div class="builder-filter-group" role="group" aria-label="Claim state">
              <span class="builder-filter-label">Claim</span>
              <button type="button" class="builder-filter active" data-claim="all">Any</button>
              <button type="button" class="builder-filter" data-claim="open">Open</button>
              <button type="button" class="builder-filter" data-claim="near">Near</button>
              <button type="button" class="builder-filter" data-claim="taken">Taken</button>
            </div>
            <div class="builder-filter-group" role="group" aria-label="Proposal type">
              <span class="builder-filter-label">Type</span>
              <button type="button" class="builder-filter active" data-type="all">Any</button>
              <button type="button" class="builder-filter" data-type="bounty">Bounty</button>
              <button type="button" class="builder-filter" data-type="direct">Campaign</button>
            </div>
          </div>
        </div>
      </details>
    </div>
  </div>`;
}

/** Card meter (exported for tests). */
export function progressHtml(p: Proposal, floor: number): string {
  if (cardPaysBuilder(p)) {
    return directGiftMeterHtml(p.balance_sats, p.target_sats, "card");
  }
  const sharedPending = sharedEscrowPendingHtml(p, "card");
  if (sharedPending != null) return sharedPending;
  const bal = p.balance_sats ?? 0;
  // Own-address row whose balance read failed: no 0 meter / "… to open".
  if (!isKnownBalance(p.balance_sats) && balanceAddressFor(p)) {
    return `<div class="project-card-meter">${balanceUnavailableHtml()}</div>`;
  }
  const remaining = Math.max(0, floor - bal);
  const open = isOpenToClaim(p, floor);
  const near = isNearFloor(p, floor);
  const isDirect = isDirectProposal(p);
  const target = fundingTargetSats(p.target_sats);
  // Claim floor is the minimum to start bounty work — "overfunded" only past the soft target.
  const over = isPastFundingTarget(bal, target);
  const campaignGoal = target || floor;
  const campaignRemaining = Math.max(0, campaignGoal - bal);
  const taken = isTakenStatus(String(p.status)) || Boolean(p.claimer);
  // "to open" / goal copy only while still raising (fundable, nobody on it).
  const stillRaising = !taken && isFundableStatus(String(p.status || ""));
  const label = over
    ? "Fully funded"
    : !stillRaising
      ? taken
        ? "Taken"
        : statusLabel(String(p.status || ""))
      : isDirect
        ? bal >= campaignGoal
          ? "Receiving"
          : `${formatSats(campaignRemaining)} to goal`
        : open
          ? "Open to apply"
          : near
            ? "Almost open"
            : `${formatSats(remaining)} to open`;
  const labelClass = over
    ? "overfunded"
    : open || (isDirect && bal >= campaignGoal)
      ? "claimable"
      : "";
  // One target at a time, one term ("to open", never "floor"): the amount to
  // open until it opens, then the goal. Not raising any more: "X raised".
  const n = (v: number) => Math.max(0, Math.floor(v)).toLocaleString("en-US");
  const st = String(p.status || "").toLowerCase();
  const paidOut = (st === "completed" || st === "bounty_settled") && bal <= 0;
  const satsLine = paidOut
    ? "Paid out on-chain"
    : !stillRaising
      ? `${n(bal)} sats raised`
      : isDirect
        ? target
          ? `${n(bal)} of ${formatSats(target)} goal`
          : formatSats(bal)
        : bal < floor
          ? `${n(bal)} of ${formatSats(floor)} to open`
          : target
            ? over
              ? `${n(bal)} sats raised · goal ${formatSats(target)}`
              : `${n(bal)} of ${formatSats(target)} goal`
            : `${n(bal)} sats raised`;
  return `<div class="project-card-meter">
    <div class="project-card-meter-top">
      <span class="${labelClass}">${label}</span>
      <span class="sats">${satsLine}</span>
    </div>
    ${fundingBarTrackHtml(bal, floor, "progress", target)}
  </div>`;
}

/** Shorten a 64-hex settle txid for card chrome. */
function shortSettleTxid(txid: string | undefined | null): string {
  const t = (txid || "").trim();
  if (t.length < 16) return t;
  return `${t.slice(0, 8)}…${t.slice(-6)}`;
}

/** Settle txid chrome for card/listing (links to explorer). */
export function settleTxidChipHtml(txid: string | undefined | null): string {
  const t = (txid || "").trim();
  if (!t || t.length !== 64) return "";
  const short = shortSettleTxid(t);
  const url = `${mempoolWeb()}/tx/${encodeURIComponent(t)}`;
  return `<a class="project-card-settle" href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener" title="Settle txid: ${escapeHtml(t)}">Settle: <span class="mono">${escapeHtml(short)}</span></a>`;
}


/** Accessible name includes the visible count so it matches the button's text. */
function cardWatchLabel(watching: boolean, title: string, count: number): string {
  const verb = watching ? "Unwatch" : "Watch";
  const name = title.trim();
  // Keep the visible count out of parentheses (axe strips parentheticals).
  return name ? `${verb} ${name}, ${count}` : `${verb} ${count}`;
}

/** Public card renderer — also used on `/endowment` funded grid. */
export function proposalCardHtml(
  p: Proposal,
  floor: number,
  lightningEnabled: boolean,
  watching: boolean,
  latest?: Map<string, CardUpdate>,
): string {
  const status = String(p.status);
  const proposer = projectCardProposerHtml(p, {
    profileHref,
    orgHref,
    escapeHtml,
    orgAvatarSlotHtml,
  });
  const viewHref = proposalHref(p.path, p.id);
  const isDirect = isDirectProposal(p);
  const typeBadge = isDirect
    ? `<span class="project-card-type" title="Organizer receives donations">Campaign</span>`
    : "";
  const endowmentBadge = p.endowment_funded
    ? `<a class="project-card-endowment" href="${href("/endowment")}" title="Proposed endowment">Proposed</a>`
    : "";
  const claimModeBadge = claimModeChipHtml(p, floor);
  const secondaryBadge = claimModeBadge
    ? claimModeBadge
    : watching
      ? `<span class="project-card-watch">Watching</span>`
      : p.lightning_address
        ? `<span class="project-card-ln" title="Donors can pay this Lightning Address.">Lightning</span>`
        : lightningEnabled &&
            p.escrow_address &&
            !listingPaysBuilder(p)
          ? `<span class="project-card-ln" title="Lightning settles into on-chain escrow">Lightning</span>`
          : "";
  const cover = safeCoverImageUrl(p.cover_image);
  const coverHtml = cover
    ? `<div class="project-card-cover"><img src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" /></div>`
    : "";
  const tags = (p.tags || [])
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 12);
  const tagsHtml = tags.length
    ? `<div class="project-card-tags" aria-label="Tags">${tags
        .map((tag) => `<span class="project-tag">${escapeHtml(tag)}</span>`)
        .join("")}</div>`
    : "";
  const views =
    typeof p.view_count === "number" && p.view_count > 0
      ? `<span class="project-card-views" title="Approximate page views">${p.view_count.toLocaleString()} views</span>`
      : "";
  const rescue = Boolean(p.rescue);
  const rescueHtml = rescue
    ? `<div class="project-card-rescue" role="status"><span>Rescue needed</span>${
        typeof p.rescue_gap_sats === "number"
          ? `<span class="mono">gap: ${formatSats(p.rescue_gap_sats)}</span>`
          : ""
      }</div>`
    : "";
  const watchCount =
    typeof p.watch_count === "number" ? p.watch_count : 0;
  const watchLabel = cardWatchLabel(watching, p.title || "", watchCount);
  const watchCtrl = p.id
    ? `<button type="button" class="project-card-watch-btn" data-card-watch="${escapeHtml(p.id)}" data-path="${escapeHtml(p.path)}" data-watch-title="${escapeHtml(p.title || "")}" data-watching="${watching ? "1" : "0"}" aria-label="${escapeHtml(watchLabel)}" title="${escapeHtml(watchLabel)}"><span class="project-card-watch-icon" aria-hidden="true">${watching ? "★" : "☆"}</span><span class="mono project-card-watch-count">${watchCount}</span></button>`
    : "";
  const settleChip = settleTxidChipHtml(p.settle_txid);
  const key = (p.id || "").trim().toUpperCase();
  const cardUpdate = key ? latest?.get(key) : undefined;
  const updateHtml = cardUpdate
    ? `<p class="project-card-update"><span class="project-card-update-kicker">Update</span> ${timeAgoHtml(cardUpdate.created_at)}${
        cardUpdate.count && cardUpdate.count > 1
          ? ` ${cardUpdate.count} updates ·`
          : ""
      } ${escapeHtml(cardUpdate.title)}</p>`
    : "";
  return `
    <article class="project-card${rescue ? " is-rescue" : ""}">
      <div class="project-card-head">
        ${statusPillHtml(status, listingPaysBuilder(p))}
        ${settleChip}
        ${typeBadge}
        ${endowmentBadge}
        ${secondaryBadge}
      </div>
      <a class="project-card-main" href="${proposalHref(p.path, p.id)}">
        ${coverHtml}
        <div class="project-card-body">
          ${rescueHtml}
          <h3>${escapeHtml(p.title)}</h3>
          <p class="project-card-excerpt">${escapeHtml(excerptFromBody(p.body, cardPaysBuilder(p)))}</p>
          ${tagsHtml}
          ${progressHtml(p, floor)}
          ${updateHtml}
          ${views}
        </div>
      </a>
      <div class="project-card-actions">
        ${proposer}
        ${watchCtrl}
        <a class="btn project-view-btn" href="${viewHref}">View</a>
      </div>
    </article>`;
}

function railHtml(
  id: string,
  title: string,
  description: string,
  proposals: Proposal[],
  floor: number,
  lightningEnabled: boolean,
  watchPaths: Set<string>,
  opts: {
    hideWhenEmpty?: boolean;
    browseHref?: string;
    latest?: Map<string, CardUpdate>;
  } = {},
): string {
  const browse = opts.browseHref || projectsHref();
  if (!proposals.length) {
    if (opts.hideWhenEmpty) return "";
    const emptyBody =
      id === "completed-projects"
        ? "Nothing here yet. Projects move here after public review and release."
          : id === "campaigns"
          ? "None yet."
          : `No ${title.toLowerCase()} yet.`;
    const emptyBrowse = opts.browseHref
      ? `<a href="${escapeHtml(opts.browseHref)}">${
          id === "campaigns" ? "Start a campaign →" : "Browse archive →"
        }</a>`
      : "";
    return `<section class="wrap-wide project-rail project-rail-empty" aria-labelledby="${id}">
      <div class="rail-head">
        <div><h2 id="${id}">${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div>
        ${emptyBrowse}
      </div>
      <div class="rail-empty">
        <p class="rail-empty-line">${escapeHtml(emptyBody)}</p>
      </div>
    </section>`;
  }
  return `<section class="wrap-wide project-rail" aria-labelledby="${id}">
    <div class="rail-head">
      <div><h2 id="${id}">${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div>
      <a href="${escapeHtml(browse)}">Browse all →</a>
    </div>
    <div class="project-rail-list">${proposals
      .map((p) => proposalCardHtml(p, floor, lightningEnabled, watchPaths.has(p.path) || Boolean(p.id && watchPaths.has(p.id)), opts.latest))
      .join("")}</div>
  </section>`;
}

function bottomCtaHtml(): string {
  return `<section class="landing-bottom-cta">
    <div class="wrap-wide landing-bottom-inner">
      <h2>List a project</h2>
      <p>${signetOnlyMode() ? "Submit a draft on signet. A reviewer posts it." : "Name a Lightning Address. A reviewer posts it."}</p>
      <div class="landing-cta-row">
        <a class="btn" href="${href("/propose")}">Start a project</a>
      </div>
    </div>
  </section>`;
}

export async function enrichBalances(proposals: Proposal[]): Promise<Proposal[]> {
  return Promise.all(
    proposals.map(async (p) => {
      const address = balanceAddressFor(p, proposals);
      if (!address) return p;
      // Catalog blob already includes balances from the Worker cron.
      if (typeof p.balance_sats === "number") return p;
      try {
        const balance_sats = await addressBalanceSats(address);
        return { ...p, balance_sats };
      } catch {
        return p;
      }
    }),
  );
}

export function sortProposals(
  proposals: Proposal[],
  key: SortKey,
  floor: number,
  latest?: Map<string, CardUpdate>,
): Proposal[] {
  const list = [...proposals];
  const stamp = (proposal: Proposal) =>
    latest?.get((proposal.id || "").trim().toUpperCase())?.created_at || "";
  const byKey = (a: Proposal, b: Proposal) => {
    if (key === "funded") return (b.balance_sats ?? 0) - (a.balance_sats ?? 0);
    if (key === "newest")
      return (b.created_at || "").localeCompare(a.created_at || "");
    if (key === "updated") {
      const aStamp = stamp(a);
      const bStamp = stamp(b);
      if (Boolean(aStamp) !== Boolean(bStamp)) return aStamp ? -1 : 1;
      if (aStamp && bStamp && aStamp !== bStamp) return bStamp.localeCompare(aStamp);
      return (b.created_at || "").localeCompare(a.created_at || "");
    }
    return (
      Math.max(0, floor - (a.balance_sats ?? 0)) -
      Math.max(0, floor - (b.balance_sats ?? 0))
    );
  };
  list.sort((a, b) => {
    const ar = a.rescue ? 1 : 0;
    const br = b.rescue ? 1 : 0;
    if (ar !== br) return br - ar;
    return byKey(a, b);
  });
  return list;
}

/** Keep the browse address shareable. Most funded is the default, so it stays off the query. */
export function browseSortSearch(search: string, sort: string): string {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  if (!sort || sort === "funded") params.delete("sort");
  else params.set("sort", sort);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function bindDiscover(
  root: ParentNode,
  proposals: Proposal[],
  floor: number,
  lightningEnabled: boolean,
  watchPaths: Set<string>,
  latest?: Map<string, CardUpdate>,
): void {
  const listEl = root.querySelector("#list")!;
  const searchEl = root.querySelector<HTMLInputElement>("#project-search");
  const sortEl = root.querySelector<HTMLSelectElement>("#project-sort");
  const sortFromUrl = new URLSearchParams(location.search).get("sort");
  if (
    sortEl &&
    (sortFromUrl === "funded" ||
      sortFromUrl === "newest" ||
      sortFromUrl === "floor" ||
      sortFromUrl === "updated")
  ) {
    sortEl.value = sortFromUrl;
  }
  const tagEl = root.querySelector<HTMLSelectElement>("#project-tag-filter");
  const statusEl = root.querySelector<HTMLSelectElement>("#project-status-filter");
  const sizeEl = root.querySelector<HTMLSelectElement>("#project-size-filter");
  const windowEl = root.querySelector<HTMLSelectElement>("#project-window-filter");
  const countEl = root.querySelector("#project-count");
  let claimFilter: ClaimFilter = /(?:^|[?&])for=builders(?:&|$)/.test(
    location.search,
  )
    ? "open"
    : "all";
  const typeFromUrl = new URLSearchParams(location.search).get("type");
  let typeFilter: TypeFilter =
    typeFromUrl === "direct" || typeFromUrl === "all" || typeFromUrl === "bounty"
      ? typeFromUrl
      : "bounty";
  let endowmentFilter: "all" | "funded" = /(?:^|[?&])endowment=1(?:&|$)/.test(
    location.search,
  )
    ? "funded"
    : "all";

  const sizeFromUrl = new URLSearchParams(location.search).get("size");
  if (
    sizeEl &&
    (sizeFromUrl === "below-floor" ||
      sizeFromUrl === "at-floor" ||
      sizeFromUrl === "overfunded")
  ) {
    sizeEl.value = sizeFromUrl;
  }

  const populateSelect = (
    select: HTMLSelectElement | null,
    values: string[],
    label: (value: string) => string,
  ) => {
    if (!select) return;
    select.innerHTML = [
      select.options[0]?.outerHTML || "",
      ...values.map(
        (value) =>
          `<option value="${escapeHtml(value)}">${escapeHtml(label(value))}</option>`,
      ),
    ].join("");
  };
  populateSelect(
    tagEl,
    [...new Set(proposals.flatMap((p) => p.tags || []))]
      .map((tag) => tag.trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b)),
    (tag) => tag,
  );
  populateSelect(
    statusEl,
    [...new Set(proposals.map((p) => String(p.status)))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b)),
    statusLabel,
  );

  const syncFilterButtons = () => {
    root.querySelectorAll<HTMLButtonElement>("[data-claim]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.claim === claimFilter);
    });
    root.querySelectorAll<HTMLButtonElement>("[data-type]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.type === typeFilter);
    });
    root.querySelectorAll<HTMLButtonElement>("[data-endowment]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.endowment === endowmentFilter);
    });
  };
  root.querySelectorAll<HTMLButtonElement>("[data-claim]").forEach((btn) => {
    btn.addEventListener("click", () => {
      claimFilter = (btn.dataset.claim || "all") as ClaimFilter;
      syncFilterButtons();
      renderList();
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      typeFilter = (btn.dataset.type || "all") as TypeFilter;
      syncFilterButtons();
      renderList();
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-endowment]").forEach((btn) => {
    btn.addEventListener("click", () => {
      endowmentFilter = (btn.dataset.endowment || "all") as "all" | "funded";
      syncFilterButtons();
      renderList();
    });
  });
  syncFilterButtons();

  const renderList = () => {
    const q = (searchEl?.value || "").trim().toLowerCase();
    const sort = (sortEl?.value || "funded") as SortKey;
    const tag = (tagEl?.value || "").toLowerCase();
    const status = (statusEl?.value || "").toLowerCase();
    const size = (sizeEl?.value || "all") as SizeFilter;
    const window = (windowEl?.value || "all") as WindowFilter;
    let filtered = proposals;
    if (q) {
      filtered = proposals.filter(
        (p) => {
          const searchable = [
            p.title,
            p.body,
            p.status,
            p.proposal_type || "bounty",
            ...(p.tags || []),
          ]
            .join(" ")
            .toLowerCase();
          return searchable.includes(q);
        },
      );
    }
    if (tag) {
      filtered = filtered.filter((p) =>
        (p.tags || []).some((proposalTag) => proposalTag.toLowerCase() === tag),
      );
    }
    if (status) {
      filtered = filtered.filter(
        (p) => String(p.status).toLowerCase() === status,
      );
    }
    if (size === "below-floor") {
      filtered = filtered.filter(
        (p) =>
          !listingPaysBuilder(p) && (p.balance_sats ?? 0) < floor,
      );
    } else if (size === "at-floor") {
      filtered = filtered.filter((p) => {
        if (listingPaysBuilder(p)) return false;
        const bal = p.balance_sats ?? 0;
        return bal >= floor && !isPastFundingTarget(bal, p.target_sats);
      });
    } else if (size === "overfunded") {
      filtered = filtered.filter((p) =>
        isPastFundingTarget(p.balance_sats ?? 0, p.target_sats),
      );
    }
    if (window !== "all") {
      const now = Date.now();
      filtered = filtered.filter((p) => {
        const isDirect =
          String(p.proposal_type || "bounty").toLowerCase() === "direct";
        const windowEnd = isDirect
          ? p.delivery_window_ends_at
          : p.funding_window_ends_at;
        const end = windowEnd ? new Date(windowEnd).getTime() : NaN;
        if (Number.isNaN(end)) return false;
        return window === "soon"
          ? end >= now && end <= now + 30 * 86400_000
          : end < now;
      });
    }
    if (claimFilter === "open") {
      filtered = filtered.filter((p) => isOpenToClaim(p, floor));
    } else if (claimFilter === "near") {
      filtered = filtered.filter((p) => isNearFloor(p, floor));
    } else if (claimFilter === "taken") {
      filtered = filtered.filter(
        (p) => isTakenStatus(String(p.status)) || Boolean(p.claimer),
      );
    }
    if (typeFilter === "bounty") {
      filtered = filtered.filter(
        (p) => String(p.proposal_type || "bounty").toLowerCase() !== "direct",
      );
    } else if (typeFilter === "direct") {
      filtered = filtered.filter(
        (p) => String(p.proposal_type || "bounty").toLowerCase() === "direct",
      );
    }
    if (endowmentFilter === "funded") {
      filtered = filtered.filter((p) => Boolean(p.endowment_funded));
    }
    filtered = sortProposals(filtered, sort, floor, latest);
    const heading = root.querySelector("#projects-heading");
    if (heading) {
      heading.textContent =
        typeFilter === "direct"
          ? "Campaigns"
          : typeFilter === "all"
            ? "Open projects"
            : "Bounties";
    }
    if (countEl) countEl.textContent = String(filtered.length);
    if (filtered.length === 0) {
      const campaignEmpty = typeFilter === "direct" && !q;
      listEl.className = "empty-state";
      listEl.innerHTML = campaignEmpty
        ? `<div class="empty-state-inner">
        <p class="empty-state-title">No campaigns yet</p>
        <p class="empty-state-body">A campaign is a cause. Donations go to the organizer’s published address.</p>
        <a class="btn" href="${href("/propose")}">Start a campaign</a>
      </div>`
        : `<div class="empty-state-inner">
        <p class="empty-state-title">No matching projects</p>
        <p class="empty-state-body">Try another search, or start something new.</p>
        <a class="btn" href="${href("/propose")}">Start a project</a>
      </div>`;
      return;
    }
    listEl.className = "project-grid";
    listEl.innerHTML = filtered
      .map((p) =>
        proposalCardHtml(
          p,
          floor,
          lightningEnabled,
          watchPaths.has(p.path) ||
            watchPaths.has(p.id || "") ||
            Boolean(p.id && watchPaths.has(p.id)),
          latest,
        ),
      )
      .join("");
    bindCardWatches(listEl, watchPaths);
  };

  const scheduleAvatars = () => {
    void hydrateAvatarSlots(root);
  };
  searchEl?.addEventListener("input", () => {
    renderList();
    scheduleAvatars();
  });
  sortEl?.addEventListener("change", () => {
    const next = browseSortSearch(location.search, sortEl.value || "funded");
    const url = `${location.pathname}${next}${location.hash}`;
    if (url !== `${location.pathname}${location.search}${location.hash}`) {
      history.replaceState(history.state, "", url);
    }
    renderList();
    scheduleAvatars();
  });
  tagEl?.addEventListener("change", () => {
    renderList();
    scheduleAvatars();
  });
  statusEl?.addEventListener("change", () => {
    renderList();
    scheduleAvatars();
  });
  sizeEl?.addEventListener("change", () => {
    renderList();
    scheduleAvatars();
  });
  windowEl?.addEventListener("change", () => {
    renderList();
    scheduleAvatars();
  });
  renderList();
  scheduleAvatars();
}

const WATCH_LOGIN_PROMPT = "Sign in to watch projects.";
const WATCH_FAILED_MESSAGE = "Couldn't update watch. Try again.";

function cardWatchStatusHost(btn: HTMLElement): HTMLElement | null {
  return btn.closest("article.project-card") ?? btn.parentElement;
}

function cardWatchStatusEl(btn: HTMLElement): HTMLElement | null {
  const host = cardWatchStatusHost(btn);
  if (!host) return null;
  let status = host.querySelector<HTMLElement>(".project-card-watch-status");
  if (!status) {
    status = document.createElement("div");
    status.className = "project-card-watch-status";
    status.setAttribute("aria-live", "polite");
    const actions = host.querySelector(".project-card-actions");
    if (actions) actions.insertAdjacentElement("afterend", status);
    else host.appendChild(status);
  }
  return status;
}

function clearCardWatchStatus(btn: HTMLElement): void {
  const status = cardWatchStatusHost(btn)?.querySelector<HTMLElement>(
    ".project-card-watch-status",
  );
  if (!status) return;
  status.hidden = true;
  status.replaceChildren();
}

function showCardWatchLogin(btn: HTMLElement): void {
  const status = cardWatchStatusEl(btn);
  if (!status) return;
  status.hidden = false;
  status.innerHTML = loginChoicesHtml(WATCH_LOGIN_PROMPT);
  bindLoginHandlers(() => {
    window.location.reload();
  });
}

function showCardWatchError(btn: HTMLElement): void {
  const status = cardWatchStatusEl(btn);
  if (!status) return;
  status.hidden = false;
  status.textContent = WATCH_FAILED_MESSAGE;
}

function settleHomeList(listEl: Element): void {
  listEl.setAttribute("aria-busy", "false");
  listEl.setAttribute("aria-label", "Open projects");
}

export function bindCardWatches(root: ParentNode, watchPaths: Set<string>): void {
  root.querySelectorAll<HTMLButtonElement>("[data-card-watch]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const id = btn.dataset.cardWatch || "";
      const path = btn.dataset.path || id;
      const watching = btn.dataset.watching === "1";
      try {
        if (watching) {
          await removeWatch(path);
          btn.dataset.watching = "0";
          watchPaths.delete(path);
          watchPaths.delete(id);
        } else {
          await addWatch(path);
          btn.dataset.watching = "1";
          watchPaths.add(path);
          if (id) watchPaths.add(id);
        }
        const icon = btn.querySelector(".project-card-watch-icon");
        if (icon) icon.textContent = btn.dataset.watching === "1" ? "★" : "☆";
        const countEl = btn.querySelector(".project-card-watch-count");
        let count = Number(countEl?.textContent || "0") || 0;
        if (countEl) {
          count = Math.max(0, count + (btn.dataset.watching === "1" ? 1 : -1));
          countEl.textContent = String(count);
        }
        const label = cardWatchLabel(
          btn.dataset.watching === "1",
          btn.dataset.watchTitle || "",
          count,
        );
        btn.setAttribute("aria-label", label);
        btn.setAttribute("title", label);
        clearCardWatchStatus(btn);
      } catch (e) {
        if ((e as Error).message === "login_required") {
          showCardWatchLogin(btn);
        } else {
          showCardWatchError(btn);
        }
      }
    });
  });
}

export function wantedRailHtml(
  rows: Awaited<ReturnType<typeof fetchWanted>>,
): string {
  const list = rows.length
    ? rows
        .slice(0, 4)
        .map((r) => wantedRowHtml(r, { fundedSuffix: false }))
        .join("")
    : wantedEmptyHtml();
  return `<section class="wrap-wide project-rail" aria-labelledby="wanted-projects">
    <div class="rail-head">
      <div><h2 id="wanted-projects">Most wanted</h2><p>Watched more than funded.</p></div>
      ${rows.length ? `<a href="${href("/wanted")}">Full list →</a>` : ""}
    </div>
    <div class="wanted-list">${list}</div>
  </section>`;
}

export async function renderHome(
  shell: HomeShell,
  opts?: { signedIn?: boolean },
): Promise<void> {
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = shell(`
    ${landingHeroHtml()}
    <div id="gap-ticker"></div>
    <div id="donations-live-mount"></div>
    <section id="activity-strip" class="wrap-wide activity-strip" hidden aria-label="Recent activity"></section>
    <div id="endowment-strip">${endowmentStripHtml(null)}</div>
    <div id="campaigns-rail"></div>
    <div id="wanted-rail"></div>
    <div id="featured-rail"></div>
    <div id="completed-rail"></div>
    <div id="maker-updates-rail"></div>
    <section class="wrap-wide landing-discover" id="projects" aria-labelledby="projects-heading">
      ${discoverToolbarHtml(0)}
      <div id="shared-escrow-note"></div>
      <div id="list" class="project-grid project-grid-skeleton" aria-busy="true" aria-label="Loading open projects">
        <div class="project-card skeleton-card"></div>
        <div class="project-card skeleton-card"></div>
        <div class="project-card skeleton-card"></div>
        <div class="project-card skeleton-card"></div>
      </div>
    </section>
    ${howItWorksHtml()}
    ${bottomCtaHtml()}
  `);

  const listEl = app.querySelector("#list")!;
  try {
    const loaded = await loadListedProposals();
    // Folder fallback includes `completed`, so hidden listings look public.
    let proposals = loaded.fromCatalog
      ? loaded.proposals
      : loaded.proposals.filter(
          (p) => String(p.status || "").trim().toLowerCase() !== "completed",
        );
    const [withBalances, lnStatus, watches, endowmentTeaser, cardLatest] = await Promise.all([
      enrichBalances(proposals),
      lightningUiAllowed()
        ? fetchLightningStatus()
        : Promise.resolve({ enabled: false }),
      fetchWatches().catch(() => []),
      fetchEndowmentTeaser(),
      fetchLatestUpdates().catch(() => new Map<string, CardUpdate>()),
    ]);
    proposals = withBalances;
    const endowmentStrip = app.querySelector("#endowment-strip");
    if (endowmentStrip) endowmentStrip.innerHTML = endowmentStripHtml(endowmentTeaser);
    const viewCounts = await fetchProposalViewsBatch(
      proposals.map((proposal) => proposal.id || "").filter(Boolean),
    ).catch(() => new Map<string, number>());
    const watchKeys = [
      ...new Set(
        proposals.flatMap((p) =>
          [watchStorageId(p.path), p.id || ""].filter(Boolean),
        ),
      ),
    ];
    const watchMeta = await fetchWatchMetaBatch(watchKeys).catch(
      (): Record<string, { count: number; weighted: number }> => ({}),
    );
    proposals = proposals.map((proposal) => {
      const view_count = proposal.id ? viewCounts.get(proposal.id) : undefined;
      const slug = watchStorageId(proposal.path);
      const meta =
        (slug && watchMeta[slug]) ||
        (proposal.id ? watchMeta[proposal.id] : undefined);
      return {
        ...proposal,
        ...(typeof view_count === "number" ? { view_count } : {}),
        ...(meta ? { watch_count: meta.count } : {}),
      };
    });
    const lightningEnabled = Boolean(lnStatus.enabled);
    const sharedNote = app.querySelector("#shared-escrow-note");
    if (sharedNote) sharedNote.innerHTML = sharedEscrowNoteHtml(proposals);
    const watchPaths = new Set(
      watches.flatMap((w) => [w.proposal_path, w.proposal_id]),
    );
    const wanted = await fetchWanted(8).catch(() => []);
    const wantedRail = app.querySelector("#wanted-rail");
    if (wantedRail) wantedRail.innerHTML = wantedRailHtml(wanted);
    const pinned = new Set<string>(); // Ops may populate this later from public config.
    const excluded = new Set<string>();
    // Exclude voided, unknown status, and catalog-blocked from rails
    const isRailExcluded = (p: Proposal): boolean => {
      const status = String(p.status || "").toLowerCase();
      if (status === "voided" || !isKnownProposalStatus(status)) return true;
      if (isCatalogDonateBlocked(p)) return true;
      return false;
    };
    const { campaigns: campaignList } = partitionListings(proposals);
    const campaigns = campaignList
      .filter((proposal) => String(proposal.status) !== "completed" && !isRailExcluded(proposal))
      .sort((a, b) => (b.balance_sats ?? 0) - (a.balance_sats ?? 0))
      .slice(0, 8);
    const campaignsRail = app.querySelector("#campaigns-rail");
    if (campaignsRail) {
      campaignsRail.innerHTML = railHtml(
        "campaigns",
        "Campaigns",
        "The organizer receives donations.",
        campaigns,
        CLAIM_FLOOR_SATS,
        lightningEnabled,
        watchPaths,
        {
          hideWhenEmpty: true,
          latest: cardLatest,
          browseHref: campaigns.length
            ? projectsHref("?type=direct")
            : href("/propose"),
        },
      );
      if (campaigns.length) bindCardWatches(campaignsRail, watchPaths);
    }
    const { bounties } = partitionListings(proposals);
    const featured = bounties
      .filter(
        (proposal) =>
          String(proposal.status) !== "completed" &&
          !excluded.has(proposal.id || "") &&
          !isRailExcluded(proposal),
      )
      .sort((a, b) => {
        const aPinned = pinned.has(a.id || "") ? 1 : 0;
        const bPinned = pinned.has(b.id || "") ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        const aScore =
          -Math.abs(CLAIM_FLOOR_SATS - (a.balance_sats ?? 0)) +
          (a.view_count ?? 0) * 100;
        const bScore =
          -Math.abs(CLAIM_FLOOR_SATS - (b.balance_sats ?? 0)) +
          (b.view_count ?? 0) * 100;
        return bScore - aScore;
      })
      .slice(0, 4);
    const completed = proposals
      .filter((proposal) => String(proposal.status) === "completed")
      .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
      .slice(0, 4);
    const gapTicker = app.querySelector("#gap-ticker");
    if (gapTicker) {
      gapTicker.innerHTML = escrowListingsOn()
        ? gapTickerHtml(proposals, CLAIM_FLOOR_SATS)
        : "";
    }
    void bindActivityStrip(app);
    void bindMakerUpdateRail(app);
    void bindDonationsLive(app);
    const featuredRail = app.querySelector("#featured-rail");
    if (featuredRail) {
      const openBounties = bounties.filter(
        (proposal) =>
          String(proposal.status) !== "completed" &&
          !excluded.has(proposal.id || "") &&
          !isRailExcluded(proposal),
      );
      const hideFeatured = featuredDuplicatesOpenList(featured, openBounties);
      featuredRail.innerHTML = hideFeatured
        ? ""
        : railHtml(
            "featured-projects",
            "Featured",
            "Close to opening.",
            featured,
            CLAIM_FLOOR_SATS,
            lightningEnabled,
            watchPaths,
            { hideWhenEmpty: true, latest: cardLatest },
          );
      if (!hideFeatured) bindCardWatches(featuredRail, watchPaths);
    }
    const completedRail = app.querySelector("#completed-rail");
    if (completedRail) {
      completedRail.innerHTML = railHtml(
        "completed-projects",
        "Recently completed",
        "Paid after review.",
        completed,
        CLAIM_FLOOR_SATS,
        lightningEnabled,
        watchPaths,
        { hideWhenEmpty: true, browseHref: href("/archive"), latest: cardLatest },
      );
      bindCardWatches(completedRail, watchPaths);
    }
    if (proposals.length === 0) {
      listEl.className = "empty-state";
      listEl.innerHTML = `<div class="empty-state-inner">
        <p class="empty-state-title">No open projects yet</p>
        <p class="empty-state-body">Be the first to list a bounty or campaign.</p>
        <a class="btn" href="${href("/propose")}">Start a project</a>
      </div>`;
      return;
    }
    bindDiscover(app, proposals, CLAIM_FLOOR_SATS, lightningEnabled, watchPaths, cardLatest);
    void hydrateAvatarSlots(app);
    const chipTimer = window.setInterval(
      () => refreshClaimModeChips(app),
      60_000,
    );
    const onHomeFocus = () => {
      if (document.visibilityState === "hidden") return;
      refreshClaimModeChips(app);
    };
    document.addEventListener("visibilitychange", onHomeFocus);
    window.addEventListener("focus", onHomeFocus);
    const stopHomeLive = () => {
      window.clearInterval(chipTimer);
      document.removeEventListener("visibilitychange", onHomeFocus);
      window.removeEventListener("focus", onHomeFocus);
    };
    const homeObs = new MutationObserver(() => {
      if (!document.contains(app) || !app.querySelector("#list")) {
        stopHomeLive();
        homeObs.disconnect();
      }
    });
    homeObs.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {
    listEl.className = "error";
    listEl.textContent = `Could not load projects: ${(e as Error).message}`;
  } finally {
    settleHomeList(listEl);
  }
}
