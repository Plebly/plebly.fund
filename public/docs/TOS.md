# Terms of Service

version: tos-2026-11-29  
published_at: 2026-11-29T00:00:00.000Z

These terms describe how the operator of [plebly.fund](https://plebly.fund) coordinates public Bitcoin funding. They are not legal advice. They do not create a company, charity, partnership, or custody relationship. Process and numeric parameters are published on the site.

## 1. Coordinator, not custodian

Plebly's server holds no keys. New listings pay the builder at the address on the listing. A listing stamped multisig, or a listing that already has an escrow address, keeps that pot. Keyholders sign those releases offline from an unsigned PSBT the Worker builds. The server holds no key for that spend.

## 2. Who accepts these terms

You must accept the current version before you **propose** (including amend) or **apply to claim** a bounty. The signed-in person who submits an org proposal covers that submit. Completing a bounty later seats you as a reviewer without a second application; that completion already accepted these terms at claim (or at propose on a direct).

Anonymous **donate** does not require these terms. Contributor ballot votes and refund-address registration do not.

Keyholder apply requires these terms **and** the published keyholder responsibilities.

Reviewer votes, dissent, keyholder signing, and keyholder election votes require the current version (or the previous version during a 30-day grace after a published bump). Bootstrap and pre-terms seats get no grace.

## 3. Review is final

Donors funded a published process, not a veto. Reviewers decide whether a deliverable meets the proposal. On an escrow listing, keyholders sign the release the reviewers approved. A listed AI Reviewer, powered by BTCDecoded Intelligence, may analyze a deliverable against its spec. That analysis is advisory and does not vote. It never releases funds.

Standard `deliverable_confirm` votes are unpaid. The reviewer seat is earned by completing a bounty; that seat’s ordinary confirmations are unpaid duty. Dispute ballots (`second_review`, `listing_challenge`, `claim_extension`) are specified at 10,000 sats per yes/no vote from forfeited-bond accounting on an escrow listing. That payout is not enabled yet.

## 4. Fees

- Listing fee: 10,000 sats, exact, to the published fee address, when the published parameters have the listing fee on. While it is off, a signed-in proposer submits a draft without that payment. A reviewer posts the listing.
- A listing that pays the builder pays the address on the listing.
- Escrow listings take a claim bond of 10,000 sats to the same fee address. Keyholders return it when the work is completed, and when an applicant is not awarded. The bond is forfeited when the claim window expires, a checkpoint is abandoned, a rebuttal expires, the claim is finally rejected, or the bond is fraudulent.
- An escrow payout takes 3% platform and 2% keyholders of that month’s disbursed set, with a 500,000 sat cap per signing keyholder, plus 1% to Bitcoin District Initiative on bounty structured-funding completions. Donor refunds and bond returns on that route are 0%.
- Bounty refunds on an escrow listing go to one pool address, the next receive index on the published escrow descriptor. Campaigns on the escrow route stay on the monthly drip.

## 5. Stall and replacement

On an escrow listing, after reviewers approve, keyholders sign a Worker-built package. The stall clock starts at `disburse_ready`. Public notices use **seat numbers**. Day 7 is a public log. Day 14 is an incident and a site banner. Replacement is a 30-day descriptor notice, and the same package waits. A 3-of-5 quorum on that route can move the coins. That residual is published.

## 6. Break-glass

`ALLOW_FORCE_OUTCOME` is an audited ops escape, not a donor veto. On an escrow listing, unclaimed refunds stay claimable.

## 7. Version changes

A new version is published in git with `published_at`. Anyone who accepted the immediately previous version may keep using it for 30 days. After that, the next gated write requires a fresh accept. People who never accepted get no grace.

## 8. Contact

Rules, parameters, and this file are public in git. There is no named legal entity and no governing-law clause in this version.
