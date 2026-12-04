import { WORKERS_API } from "./config";
import { platformUsesEscrow } from "./funding-route";
import {
  KEYHOLDER_CAP_SATS,
  KEYHOLDER_FEE_PERCENT,
  PLATFORM_FEE_PERCENT,
  SUBMISSION_FEE_SATS,
} from "./generated/parameters";
import { href, projectsHref } from "./router";
import { escapeHtml, formatSats } from "./util";

export type ParametersShell = (inner: string) => string;

const api = () => WORKERS_API.replace(/\/$/, "");

type ParamsPayload = {
  platform_fee_percent: number;
  keyholder_fee_percent: number;
  total_fee_percent: number;
  keyholder_cap_sats: number;
  keyholders: {
    github: string;
    xpub: string | null;
    fingerprint: string | null;
    invited_at?: string;
    signing_count?: number;
  }[];
  funding_route?: string;
  listing_fee_enabled?: boolean;
  onchain_payments_enabled?: boolean;
  lightning_payments_enabled?: boolean;
  signet_only?: boolean;
  submission_fee_sats?: number;
  reviewer_reserve_percent?: number;
};

export async function renderParameters(shell: ParametersShell): Promise<void> {
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = shell(`
    <section class="wrap-wide detail">
      <p class="loading">Loading parameters…</p>
    </section>
  `);
  const res = await fetch(`${api()}/parameters`).catch(() => null);
  const live = res?.ok
    ? ((await res.json()) as ParamsPayload)
    : null;
  const platform = live?.platform_fee_percent ?? PLATFORM_FEE_PERCENT;
  const kh = live?.keyholder_fee_percent ?? KEYHOLDER_FEE_PERCENT;
  const cap = live?.keyholder_cap_sats ?? KEYHOLDER_CAP_SATS;
  const roster = live?.keyholders || [];
  const escrowOn = platformUsesEscrow(live?.funding_route);
  const routeRow = `<div class="about-param">
          <dt>Funding route for new listings</dt>
          <dd><span class="about-param-value">${escrowOn ? "Multisig escrow" : "Pay the builder"}</span>
          <span class="about-param-hint">${
            escrowOn
              ? "A keyholder quorum set new listings to multisig escrow. A listing keeps the route it was listed with."
              : "New listings pay the builder."
          }</span></dd>
        </div>`;
  const feeSats = live?.submission_fee_sats ?? SUBMISSION_FEE_SATS;
  const feeRow =
    live && typeof live.listing_fee_enabled === "boolean"
      ? `<div class="about-param">
          <dt>Listing fee</dt>
          <dd><span class="about-param-value">${
            live.listing_fee_enabled ? escapeHtml(formatSats(feeSats)) : "Off"
          }</span>
          <span class="about-param-hint">${
            live.listing_fee_enabled
              ? "Exact payment to the fee address before a project is listed."
              : `A signed-in proposer submits a draft without a fee. A reviewer posts it. The amount is ${escapeHtml(formatSats(feeSats))} when the fee is on.`
          }</span></dd>
        </div>`
      : "";
  const payRow =
    live &&
    (typeof live.onchain_payments_enabled === "boolean" ||
      typeof live.lightning_payments_enabled === "boolean")
      ? `<div class="about-param">
          <dt>On-chain payments</dt>
          <dd><span class="about-param-value">${live.onchain_payments_enabled === false ? "Off" : "On"}</span>
          <span class="about-param-hint">${
            live.onchain_payments_enabled === false
              ? "Donors do not pay an on-chain address."
              : "Donors can pay an on-chain address."
          }</span></dd>
        </div>
        <div class="about-param">
          <dt>Lightning</dt>
          <dd><span class="about-param-value">${live.lightning_payments_enabled ? "On" : "Off"}</span>
          <span class="about-param-hint">${
            live.lightning_payments_enabled
              ? "Donors pay the builder's Lightning Address."
              : "A Lightning Address is not accepted."
          }</span></dd>
        </div>${
          typeof live.signet_only === "boolean"
            ? `<div class="about-param">
          <dt>Signet only</dt>
          <dd><span class="about-param-value">${live.signet_only ? "On" : "Off"}</span>
          <span class="about-param-hint">${
            live.signet_only
              ? "Gifts are signet coins. Lightning cannot move real bitcoin."
              : "Gifts are real Lightning bitcoin."
          }</span></dd>
        </div>`
            : ""
        }`
      : "";
  const escrowFees = escrowOn
    ? `<div class="about-param">
          <dt>Platform fee</dt>
          <dd><span class="about-param-value">${escapeHtml(String(platform))}%</span>
          <span class="about-param-hint">Of that month’s disbursed bounty total.</span></dd>
        </div>
        <div class="about-param">
          <dt>Keyholder fee</dt>
          <dd><span class="about-param-value">${escapeHtml(String(kh))}%</span>
          <span class="about-param-hint">Split among the keyholders who signed that month. Cap ${escapeHtml(formatSats(cap))} per keyholder.</span></dd>
        </div>
        <div class="about-param">
          <dt>Reviewer reserve</dt>
          <dd><span class="about-param-value">${escapeHtml(String(live?.reviewer_reserve_percent ?? 2))}%</span>
          <span class="about-param-hint">Held from a structured escrow bounty. It is not reviewer pay.</span></dd>
        </div>
        <div class="about-param">
          <dt>Total take</dt>
          <dd><span class="about-param-value">${escapeHtml(String(platform + kh))}%</span>
          <span class="about-param-hint">Taken from an escrow payout. A direct payment has no fee. Bond and donor refunds are 0%.</span></dd>
        </div>`
    : "";
  const rosterHtml = escrowOn
    ? `<h2>Active keyholders</h2>
      ${
        roster.length
          ? `<table class="about-keyholders-table"><thead><tr><th>Handle</th><th>Fingerprint</th><th>xpub</th><th>Signed</th></tr></thead><tbody>${roster
              .map(
                (k) =>
                  `<tr><td>${escapeHtml(k.github)}</td><td class="mono">${escapeHtml(k.fingerprint || "—")}</td><td class="mono about-kh-xpub">${escapeHtml(k.xpub || "—")}</td><td>${escapeHtml(String(k.signing_count || 0))}</td></tr>`,
              )
              .join("")}</tbody></table>`
          : `<p class="muted">No active keyholders published yet.</p>`
      }`
    : "";
  app.innerHTML = shell(`
    <section class="wrap-wide detail">
      <header class="declined-head">
        <p class="eyebrow"><a href="${href("/about")}">About</a></p>
        <h1>Parameters</h1>
        <p class="lede">${
          escrowOn
            ? "These fees apply when an escrow pays out. A payment straight to the builder has no platform fee. Keyholders sign escrow payouts, from a monthly batch, not per project."
            : "New listings pay the builder."
        }</p>
      </header>
      <dl class="about-params">
        ${escrowFees}
        ${routeRow}
        ${feeRow}
        ${payRow}
      </dl>
      ${rosterHtml}
      ${
        escrowOn
          ? `<p class="muted">Some dispute votes pay 10,000 sats each, from forfeited claim bonds. That payment is not enabled yet. Ordinary completion review is unpaid.</p>`
          : `<p class="muted">Ordinary completion review is unpaid.</p>`
      }
      <p class="muted"><a href="${href("/reviewer-responsibilities")}">Reviewer rules</a>${
        escrowOn
          ? ` · <a href="${href("/keyholder-responsibilities")}">Keyholder responsibilities</a>`
          : ""
      } · <a href="${href("/terms")}">Terms</a> · <a href="${projectsHref()}">Projects</a></p>
    </section>
  `);
}
