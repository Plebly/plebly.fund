import "./style.css";
import "@fortawesome/fontawesome-free/css/fontawesome.min.css";
import "@fortawesome/fontawesome-free/css/brands.min.css";
import "@fortawesome/fontawesome-free/css/solid.min.css";
import { renderAbout } from "./about-page";
import { loadFundingRoute, escrowListingsOn } from "./funding-route";
import { renderParameters } from "./parameters-page";
import { renderKeyholderDuties } from "./keyholder-duties-page";
import { renderReviewerRules } from "./reviewer-rules-page";
import { renderTerms } from "./terms-page";
import { fetchAdminMe } from "./admin-me";
import { renderArchive } from "./archive-page";
import { renderDonations } from "./donations-page";
import { renderEndowment } from "./endowment-page";
import { WORKERS_API, assertParametersNetwork, signetOnlyMode } from "./config";

assertParametersNetwork();
import { renderGovernance } from "./governance-page";
import { renderHome } from "./home-page";
import {
  consumeSessionFromHash,
  fetchCurrentUser,
  fetchUnreadNotificationCount,
  bindLoginHandlers,
  loginMenuHtml,
  logout,
  accountNavLabel,
  currentReturnPath,
  bindNotificationDropdown,
  notificationNavBadgeHtml,
  setUnreadNotificationCount,
  type AuthUser,
} from "./auth";
import { renderMissingProposal, renderProposalPage } from "./proposal-page";
import { endDonateProject, installDonateClickCapture } from "./proposal-ui";
import { renderPublicOrgProfile } from "./org-page";
import { renderStats } from "./stats-page";
import { renderWanted } from "./wanted-page";
import { syncStoredCreditPreferencesFromProfile } from "./funder-credit";
import { pleblySocialAccountsHtml } from "./icons";
import { SITE_NAV_ID, bindMobileNav, mobileNavToggleHtml } from "./nav-menu";
import { findListedProposalById } from "./github";
import {
  applySeo,
  appPathname,
  bindSpaNavigation,
  href,
  migrateHashRoute,
  navigate,
  parseLocation,
  campaignsHref,
  projectsHref,
  scrollToHashId,
  seoForRoute,
} from "./router";
import type { Route } from "./types";
import { applyStandaloneClass, registerPwaServiceWorker } from "./pwa";
import { signetSiteBannerHtml } from "./signet";
import { installStaleChunkReload } from "./stale-chunk";
import { installModalA11y } from "./modal-a11y";
import { bindSkipLink, ensureMainFocusTarget } from "./skip-link";
import { escapeHtml, proposalStablePath } from "./util";
import { syncWebPushIfEnabled } from "./web-push";

/** Styles land with this module — first paint used index.html skeleton chrome. */
document.documentElement.classList.add("app-ready");
applyStandaloneClass();
void registerPwaServiceWorker();
// Capture Donate clicks before any route finishes — modal mount must not wait
// on builder-panel /claims.
installDonateClickCapture();
// A deploy while this tab is open removes the old chunks: prompt a reload
// instead of leaving a blank view when a lazy import fails.
installStaleChunkReload();
// Every .site-modal: Tab stays inside, Esc closes, focus returns to the opener.
installModalA11y();
// One skip link (in index.html, outside #app): focus main on activate.
bindSkipLink();

const app = document.querySelector<HTMLDivElement>("#app")!;

let currentUser: AuthUser | null = null;
let unreadNotifications = 0;
/** Platform config admin (Plebly org member). */
let platformAdminNav = false;

function route(): Route {
  return parseLocation();
}

async function refreshPlatformAdminNav(): Promise<void> {
  platformAdminNav = false;
  if (!currentUser || !WORKERS_API) return;
  try {
    const me = await fetchAdminMe();
    platformAdminNav = Boolean(me.admin);
  } catch {
    platformAdminNav = false;
  }
}

function opsNavHtml(): string {
  const here = route().name;
  const items: { name: string; href: string; label: string }[] = [
    { name: "reviewers", href: href("/reviewers"), label: "Reviewers" },
  ];
  if (escrowListingsOn()) {
    items.splice(1, 0, {
      name: "keyholders",
      href: href("/keyholders"),
      label: "Keyholders",
    });
  }
  if (platformAdminNav) {
    items.push({ name: "admin", href: href("/admin"), label: "Admin" });
  }
  const links = items
    .map((item) => {
      const on = item.name === here;
      return `<a href="${item.href}"${on ? ' class="active" aria-current="page"' : ""}>${item.label}</a>`;
    })
    .join("");
  const openHere = items.some((item) => item.name === here);
  return `<details class="login-menu nav-ops">
      <summary${openHere ? ' class="active"' : ""}>Ops</summary>
      <div class="login-menu-panel">${links}</div>
    </details>`;
}

function authNavHtml(): string {
  if (!WORKERS_API) return "";
  if (currentUser) {
    const label = accountNavLabel(currentUser);
    const badge = notificationNavBadgeHtml(unreadNotifications);
    return `<span class="nav-divider" aria-hidden="true"></span>
      ${opsNavHtml()}
      <span class="nav-account-wrap" data-nav-account-wrap>
        <a href="${href("/account")}" data-nav-account class="nav-account ${route().name === "account" ? "active" : ""}">${escapeHtml(label)}</a>
        ${badge}
      </span>
      <button type="button" class="link-btn" id="logout-btn">Log out</button>`;
  }
  return `<span class="nav-divider" aria-hidden="true"></span>
    ${loginMenuHtml(currentReturnPath())}`;
}

function listingNav(): { bounties: boolean; campaigns: boolean } {
  const home = route().name === "home";
  const campaigns =
    home && new URLSearchParams(location.search).get("type") === "direct";
  return { bounties: home && !campaigns, campaigns };
}

function siteFooterHtml(routeName: string): string {
  const fa = (name: string) => (routeName === name ? ' class="active"' : "");
  const listing = listingNav();
  return `<footer class="site-footer">
    <div class="wrap-wide footer-inner">
      <div class="footer-brand">
        <a class="footer-brand-name" href="${href("/")}">Plebly</a>
        <p class="footer-tagline">${signetOnlyMode() ? "Bitcoin on-chain." : "Lightning to the builder."} Plebly's server holds no keys.</p>
      </div>
      <nav class="footer-nav" aria-label="Site">
        <div class="footer-col">
          <h2 class="footer-col-title">Browse</h2>
          <a href="${projectsHref()}"${listing.bounties ? ' class="active"' : ""}>Bounties</a>
          <a href="${campaignsHref()}"${listing.campaigns ? ' class="active"' : ""}>Campaigns</a>
          <a href="${href("/wanted")}"${fa("wanted")}>Most wanted</a>
          <a href="${href("/donations")}"${fa("donations")}>Donations</a>
          <a href="${href("/archive")}"${fa("archive")}>Archive</a>
        </div>
        <div class="footer-col">
          <h2 class="footer-col-title">Contribute</h2>
          <a href="${href("/propose")}"${fa("propose")}>Start a project</a>
          <a href="${href("/reviewers")}"${fa("reviewers")}>Reviewers</a>
          <a href="${href("/reviewer-responsibilities")}"${fa("reviewerDuties")}>Reviewer rules</a>
          ${
            escrowListingsOn()
              ? `<a href="${href("/keyholders")}">Apply as keyholder</a>
          <a href="${href("/keyholder-responsibilities")}"${fa("khDuties")}>Keyholder responsibilities</a>`
              : ""
          }
        </div>
        <div class="footer-col">
          <h2 class="footer-col-title">About</h2>
          <a href="${href("/about")}"${fa("about")}>About</a>
          <a href="${href("/endowment")}"${fa("endowment")}>Proposed endowment</a>
          <a href="${href("/parameters")}"${fa("params")}>Parameters</a>
          <a href="${href("/terms")}"${fa("terms")}>Terms</a>
          <a href="${href("/stats")}"${fa("stats")}>Stats</a>
        </div>
        <div class="footer-col footer-col-follow">
          <h2 class="footer-col-title">Follow</h2>
          ${pleblySocialAccountsHtml()}
        </div>
      </nav>
    </div>
  </footer>`;
}

function shell(inner: string): string {
  const r = route();
  const active = (name: string) => (r.name === name ? "active" : "");
  const current = (name: string) =>
    r.name === name ? ' aria-current="page"' : "";
  const listing = listingNav();
  return `
    ${signetSiteBannerHtml()}
    <header class="wrap-wide site-header">
      <a class="brand" href="${href("/")}">
        <img src="${import.meta.env.BASE_URL}logo.jpeg" alt="" width="28" height="28" />
        <span>Plebly</span>
      </a>
      ${mobileNavToggleHtml()}
      <div class="header-end" id="${SITE_NAV_ID}">
        <nav class="nav" aria-label="Primary">
          <a href="${projectsHref()}" class="${listing.bounties ? "active" : ""}"${listing.bounties ? ' aria-current="page"' : ""}>Bounties</a>
          <a href="${campaignsHref()}" class="${listing.campaigns ? "active" : ""}"${listing.campaigns ? ' aria-current="page"' : ""}>Campaigns</a>
          <a href="${href("/propose")}" class="${active("propose")}"${current("propose")}>Start a project</a>
          <a href="${href("/about")}" class="${active("about")}"${current("about")}>About</a>
          ${authNavHtml()}
        </nav>
      </div>
    </header>
    <main id="main-content" tabindex="-1">${inner}</main>
    ${siteFooterHtml(r.name)}
  `;
}

function bindAuthHandlers() {
  ensureMainFocusTarget();
  document.getElementById("logout-btn")?.addEventListener("click", async () => {
    await logout();
    currentUser = null;
    void render();
  });
  bindLoginHandlers(() => void render());
  bindNotificationDropdown();
  bindMobileNav();
}

function scrollToHashTarget(): void {
  scrollToHashId(location.hash);
}

async function render() {
  await loadFundingRoute();
  // Any page that isn't a project page: no project is active any more, its
  // Donate context is cleared and its modal closed (proposal-ui.ts).
  if (route().name !== "proposal") endDonateProject();
  currentUser = await fetchCurrentUser();
  if (currentUser?.funder_credit) {
    syncStoredCreditPreferencesFromProfile(currentUser.funder_credit);
  }
  unreadNotifications = currentUser
    ? await fetchUnreadNotificationCount().catch(() => 0)
    : 0;
  if (currentUser) void syncWebPushIfEnabled();
  await refreshPlatformAdminNav();
  const r = route();
  const ctx = {
    user: currentUser,
    routeName: r.name,
    shell,
    rerender: () => void render(),
    setUnreadNotifications: (count: number) => {
      unreadNotifications = setUnreadNotificationCount(count);
    },
  };

  if (r.name === "work") {
    navigate("/account?tab=watching", { replace: true });
    return;
  }
  if (r.name === "account") {
    applySeo(seoForRoute(r));
    const tabParam = new URLSearchParams(location.search).get("tab");
    const initialTab = (
      tabParam === "watching" ||
      tabParam === "claims" ||
      tabParam === "funds" ||
      tabParam === "proposals" ||
      tabParam === "notifications" ||
      tabParam === "receipts" ||
      tabParam === "profile"
        ? tabParam
        : undefined
    ) as
      | "profile"
      | "watching"
      | "claims"
      | "funds"
      | "proposals"
      | "notifications"
      | "receipts"
      | undefined;
    // Account + public profile pages: load on demand (own chunk).
    const { renderAccount } = await import("./profile-pages");
    await renderAccount(ctx, initialTab);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "propose") {
    applySeo(seoForRoute(r));
    // Proposal wizard is only for proposers: load it on demand (own chunk).
    const { renderPropose } = await import("./propose-page");
    await renderPropose(ctx);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "profile") {
    applySeo(seoForRoute(r));
    const { renderPublicProfile } = await import("./profile-pages");
    await renderPublicProfile(ctx, r.username);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "org") {
    applySeo(seoForRoute(r));
    await renderPublicOrgProfile(shell, r.login, currentUser);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "about") {
    applySeo(seoForRoute(r));
    await renderAbout(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "stats") {
    applySeo(seoForRoute(r));
    await renderStats(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "wanted") {
    applySeo(seoForRoute(r));
    await renderWanted(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "endowment") {
    applySeo(seoForRoute(r));
    await renderEndowment(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "admin") {
    applySeo(seoForRoute(r));
    // Admin desk is only for platform admins: load it on demand (own chunk).
    const { renderAdmin } = await import("./admin-page");
    await renderAdmin(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "archive") {
    applySeo(seoForRoute(r));
    await renderArchive(shell, r.tab);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "donations") {
    applySeo(seoForRoute(r));
    await renderDonations(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "keyholders") {
    applySeo(seoForRoute(r));
    // Keyholder desk is only for signers: load it on demand (own chunk).
    const { renderKeyholders } = await import("./keyholders-page");
    await renderKeyholders(shell, currentUser);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "khDuties") {
    applySeo(seoForRoute(r));
    if (appPathname() !== "/keyholder-responsibilities") {
      history.replaceState(null, "", href("/keyholder-responsibilities"));
    }
    await renderKeyholderDuties(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "reviewers") {
    applySeo(seoForRoute(r));
    await renderGovernance(shell, currentUser);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "reviewerDuties") {
    applySeo(seoForRoute(r));
    if (appPathname() !== "/reviewer-responsibilities") {
      history.replaceState(null, "", href("/reviewer-responsibilities"));
    }
    renderReviewerRules(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "params") {
    applySeo(seoForRoute(r));
    await renderParameters(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "terms") {
    applySeo(seoForRoute(r));
    await renderTerms(shell);
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  if (r.name === "notFound") {
    applySeo({ ...seoForRoute(r), path: appPathname() });
    const app = document.querySelector<HTMLDivElement>("#app")!;
    app.innerHTML = shell(`
      <section class="wrap-wide detail">
        <a class="back-link" href="${projectsHref()}">← Bounties</a>
        <div class="empty-state">
          <div class="empty-state-inner">
            <h1 class="empty-state-title">Page not found</h1>
            <p class="empty-state-body">Nothing here. The project listing or page may have moved.</p>
            <p><a class="btn ghost" href="${projectsHref()}">Browse projects</a></p>
          </div>
        </div>
      </section>`);
    bindAuthHandlers();
    return;
  }
  if (r.name === "proposal") {
    // Stable /p/{id}: resolve via Worker idmap (O(1)). Legacy /proposal/... uses path directly.
    // Bare /proposal/{id} uses the same lookup as /p/{id} and canonicalizes to it.
    if (r.stable && appPathname().startsWith("/proposal/")) {
      history.replaceState(null, "", href(proposalStablePath(r.id)));
    }
    const proposal = r.stable ? await findListedProposalById(r.id) : null;
    const path = proposal?.path || (!r.stable ? r.id : "");
    if (!path) {
      endDonateProject();
      renderMissingProposal(shell, r.id);
      bindAuthHandlers();
      return;
    }
    await renderProposalPage(
      path,
      shell,
      currentUser,
      () => {
        void render();
      },
      proposal,
    );
    bindAuthHandlers();
    scrollToHashTarget();
    return;
  }
  applySeo(seoForRoute({ name: "home" }));
  await renderHome(shell, { signedIn: Boolean(currentUser) });
  bindAuthHandlers();
  scrollToHashTarget();
}

void (async () => {
  migrateHashRoute();
  await consumeSessionFromHash();
  bindSpaNavigation();
  window.addEventListener("popstate", () => void render());
  await render();
})();
