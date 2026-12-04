/**
 * Network notice for public/llms.txt and public/llms-full.txt.
 *
 * On a signet build both files say up front that listings are signet test
 * listings. On mainnet (and testnet) builds the notice is removed, so a
 * committed or previously generated signet copy never leaks into mainnet.
 */

export const LLMS_SIGNET_NOTICE =
  "**Test network (signet):** This Plebly build runs on Bitcoin signet. Every listed project is a signet test listing funded with test coins that have no value, not a live mainnet project. Addresses on listings are signet (tb1) addresses.";

/** Signet build with SIGNET_ONLY off: gifts are real Lightning, not test coins. */
export const LLMS_LIGHTNING_NOTICE =
  "**Lightning:** Gifts on this build are real bitcoin, paid to the builder's Lightning Address. They are not signet coins. The listing address only signs the listing.";

/**
 * Earlier notice text. One version also said "listings share one test escrow".
 * Stripped like the current notice so a copy built with the old text never
 * ends up with two notices.
 */
export const LEGACY_LLMS_SIGNET_NOTICES = [
  "**Test network (signet):** This Plebly build runs on Bitcoin signet. Every listed project is a signet test listing funded with test coins that have no value, not a live mainnet project. Escrow addresses are signet (tb1) addresses.",
  "**Test network (signet):** This Plebly build runs on Bitcoin signet. Every listed project is a signet test listing funded with test coins that have no value, not a live mainnet project. Escrow addresses are signet (tb1) addresses, and listings share one test escrow.",
];

export function isSignetNetwork(network) {
  return String(network || "").toLowerCase() === "signet";
}

/** Same rule as the site: an explicit SIGNET_ONLY wins. Unset signet stays on test coins. */
export function signetOnlyBuild() {
  const flag = String(process.env.VITE_SIGNET_ONLY || "").toLowerCase();
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  const network = String(process.env.VITE_BITCOIN_NETWORK || "signet").toLowerCase();
  if (network !== "signet") return false;
  const lightning = String(process.env.VITE_LIGHTNING_PAYMENTS || "").toLowerCase();
  const onchain = String(process.env.VITE_ONCHAIN_PAYMENTS || "").toLowerCase();
  const lightningOn = lightning === "1" || lightning === "true";
  const onchainOff = onchain === "0" || onchain === "false";
  return !(lightningOn && onchainOff);
}

export function fundingLines(signetOnly) {
  if (signetOnly) {
    return {
      submit:
        "1. Submit: A signed-in person submits a draft on signet. A reviewer posts it.",
      donate:
        "2. Donate: Anyone sends Bitcoin to the address on the listing. Those coins are signet and have no value.",
      lightning:
        "Signet gifts go to the address on the listing. Real Lightning is off.",
      fee: "- Submission fee: off. A signed-in proposer submits a draft. A reviewer posts it.",
    };
  }
  return {
    submit:
      "1. Submit: A signed-in person submits a draft. A reviewer posts it. No listing fee is due.",
    donate:
      "2. Donate: Anyone pays the builder's Lightning Address. The on-chain address signs the listing. Donors do not pay that address.",
    lightning:
      "A listing names a Lightning Address. Donors pay that address. Plebly does not receive it.",
    fee: "- Submission fee: off. A signed-in proposer submits a draft. A reviewer posts it. The published amount applies only when the fee is on.",
  };
}

export function applyFundingCopy(text, signetOnly) {
  const lines = fundingLines(signetOnly);
  return text
    .split("\n")
    .map((line) => {
      if (line.startsWith("1. Submit:")) return lines.submit;
      if (line.startsWith("2. Donate:")) return lines.donate;
      if (line.startsWith("- Submission fee:")) return lines.fee;
      if (
        line.startsWith("A creator can publish a Lightning Address.") ||
        line.startsWith("A listing names a Lightning Address.") ||
        line.startsWith("Signet gifts go to the address")
      ) {
        return lines.lightning;
      }
      return line;
    })
    .join("\n");
}

function signetNotice() {
  const flag = String(process.env.VITE_SIGNET_ONLY || "").toLowerCase();
  if (flag === "0" || flag === "false") return LLMS_LIGHTNING_NOTICE;
  return LLMS_SIGNET_NOTICE;
}

function stripNotice(text) {
  let out = text;
  for (const notice of [
    LLMS_SIGNET_NOTICE,
    LLMS_LIGHTNING_NOTICE,
    ...LEGACY_LLMS_SIGNET_NOTICES,
  ]) {
    out = out.split(`${notice}\n\n`).join("");
  }
  return out;
}

/**
 * llms.txt: insert after the llmstxt.org summary blockquote.
 * llms-full.txt: insert after the H1 title.
 */
export function withNetworkNotice(text, network, kind = "llms") {
  const clean = stripNotice(text);
  if (!isSignetNetwork(network)) return clean;
  const notice = signetNotice();
  const lines = clean.split("\n");
  const anchor =
    kind === "llms"
      ? lines.findIndex((l) => l.startsWith("> "))
      : lines.findIndex((l) => l.startsWith("# "));
  if (anchor < 0) return `${notice}\n\n${clean}`;
  // Skip the blank line after the anchor so the notice is its own paragraph.
  const at = lines[anchor + 1] === "" ? anchor + 2 : anchor + 1;
  lines.splice(at, 0, notice, "");
  return lines.join("\n");
}
