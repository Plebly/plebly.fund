#!/usr/bin/env node
/**
 * Refresh public/llms.txt with a curated index + live Projects section
 * (from Worker catalog when available). Follows https://llmstxt.org/
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { liveWorkersApi } from "./live-api.mjs";
import {
  applyFundingCopy,
  signetOnlyBuild,
  withNetworkNotice,
} from "./llms-network-notice.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "llms.txt");
const outFull = join(root, "public", "llms-full.txt");
const NETWORK = process.env.VITE_BITCOIN_NETWORK || "signet";
const WORKERS = process.env.VITE_WORKERS_API || liveWorkersApi();
const SITE = "https://plebly.fund";

async function loadProjects() {
  try {
    const res = await fetch(
      `${WORKERS.replace(/\/$/, "")}/proposals/catalog?scope=listed`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) throw new Error(`catalog ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data.proposals) ? data.proposals : [];
    return list
      .filter((p) => p && typeof p.id === "string" && p.id.trim())
      .slice(0, 40)
      .map((p) => {
        const id = p.id.trim().toLowerCase();
        const title = (p.title || id).trim();
        const status = (p.status || "listed").trim();
        const note = [status, p.excerpt].filter(Boolean).join(" — ").slice(0, 120);
        return { id, title, note };
      });
  } catch (e) {
    console.warn("build-llms: catalog unavailable:", e.message || e);
    return [];
  }
}

function render(projects) {
  const projectLines =
    projects.length > 0
      ? projects.map(
          (p) =>
            `- [${p.title}](${SITE}/p/${encodeURIComponent(p.id)}): ${p.note || "Open Bitcoin work on Plebly"}`,
        )
      : [
          `- [Open projects on the home page](${SITE}/): Live listed projects (catalog unavailable at build time)`,
        ];

  const blurb = `Plebly is a public funding platform for Bitcoin development and research. New listings pay the builder. That payment is final. Plebly's server holds no keys.`;
  const listings = `Listings are on the site at ${SITE}. A direct payment takes no platform fee.`;
  return `# Plebly

> ${blurb}

${listings}

## Site

- [Home / open projects](${SITE}/): Browse listed projects
- [About](${SITE}/about): Beliefs, how it works, fees, and network status
- [Start a project](${SITE}/propose): ${
    signetOnlyBuild()
      ? "List a bounty or campaign (login; a reviewer posts the draft)"
      : "List a bounty or campaign (login; name a Lightning Address; a reviewer posts the draft)"
  }
- [Funding stats](${SITE}/stats): Public funding and completion totals
- [Reviewers](${SITE}/reviewers): Reviewer roster and open decisions
- [Reviewer rules](${SITE}/reviewer-responsibilities): Who can review and how a vote passes
- [Full context for LLMs](${SITE}/llms-full.txt): Longer plain-text overview of product rules and flows

## Projects

${projectLines.join("\n")}

## For agents

- [OpenAPI spec](https://api.plebly.fund/openapi.json): Read-only JSON description of the public bounty endpoints
- [MCP endpoint](https://api.plebly.fund/mcp): Read-only MCP server (Streamable HTTP, POST) for listing and reading open bounties. No key needed

## Protocol (published rules)

- [PARAMETERS.md](https://github.com/Plebly/proposals/blob/main/PARAMETERS.md): Fees, claim floor, windows
- [TESTING.md](https://github.com/Plebly/proposals/blob/main/TESTING.md): Signet / end-to-end testing notes

## Optional

- [Sitemap](${SITE}/sitemap.xml): Machine-readable page index
- [robots.txt](${SITE}/robots.txt): Crawler policy
- [humans.txt](${SITE}/humans.txt): Site maintainers
- [Plebly on X](https://x.com/joinplebly): Product updates
- [Plebly on GitHub](https://github.com/Plebly): Organization and open source
`;
}

async function main() {
  const projects = await loadProjects();
  writeFileSync(out, withNetworkNotice(render(projects), NETWORK, "llms"));
  console.log(
    `Wrote llms.txt (${projects.length} project link${projects.length === 1 ? "" : "s"}, ${NETWORK})`,
  );
  // llms-full.txt is hand-written; only the network notice is managed here.
  const full = applyFundingCopy(readFileSync(outFull, "utf8"), signetOnlyBuild());
  writeFileSync(outFull, withNetworkNotice(full, NETWORK, "full"));
  console.log(`Wrote llms-full.txt (${NETWORK})`);
}

await main();
