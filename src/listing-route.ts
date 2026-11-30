import { escrowListingsOn } from "./funding-route";

/**
 * How this listing pays. An explicit stamp wins. An escrow address with no
 * stamp stays escrow. Otherwise the listing follows the platform route.
 */
export function listingPaysBuilder(p: {
  funding_route?: string | null;
  escrow_address?: string | null;
} | null | undefined): boolean {
  if (!p) return !escrowListingsOn();
  if (p.funding_route === "direct-builder") return true;
  if (p.funding_route === "multisig") return false;
  if (String(p.escrow_address || "").trim()) return false;
  return !escrowListingsOn();
}
