# Decisions

Technical decisions are recorded here as they are made, per ETHGlobal's spec-driven workflow rule.

## D1 — Canonical CCA v2.1.0, never a protocol fork

Use `Uniswap/continuous-clearing-auction` at tag `v2.1.0` as a dependency. The spike deploys the
canonical bytecode onto forked Sepolia state; no source of the auction contract is modified.

*Why:* sponsor alignment, and the pod's safety argument depends on CCA behaviour staying as
specified (`claimTokens` permissionless, `owner` fixed at `submitBid`).

## D2 — One pod per bid, pod is the CCA bid owner

`BidPod` escrows the seller's currency and calls `submitBid(..., _owner = address(pod), ...)`.
Accounting is therefore one-bid-per-pod with no attribution ambiguity, and any external exit or
claim can only ever pay the pod.

## D3 — The pod does not compute fills

**Revised during the spike.** The spike showed `bids(bidId).tokensFilled` is `0` until the CCA
processes an exit. Re-implementing `cumulativeMps` accounting on-chain would have cost hours and
duplicated protocol logic. Instead:

- `exit(...)` calls the CCA and caches nothing that requires math.
- `finalize()` captures the holder, burns the NFT, then reads `tokensFilled` after exit and before
  claim as a verification, not a computation, and sweeps `cca.token()` and `cca.currency()` to
  that holder.
- Listing/trading uses a fixed `askPrice` and needs no fill data.

## D4 — Off-chain signals for agent decisions

- Outbid/partial detection: latest checkpoint `clearingPrice >= bid.maxPrice`.
- Exit hints (`lastFullyFilledCheckpointBlock`, `outbidBlock`): derived from
  `CheckpointUpdated` off-chain and passed as arguments into `exit(tokenId, …)`.

No LLM in the core loop; every agent action is deterministic and auditable from the tx trace.

## D5 — Settlement split into exit and finalize

`exit` is allowed once the auction is over (or the bid is outbid) and only performs the CCA exit.
`finalize` requires graduation + `block.number >= claimBlock` (or a completed non-graduating
auction), captures the current holder, burns the NFT, then performs the claim and payout.

The NFT is never burned in `exit`, so a claim can keep trading up to settlement.

## D6 — Plain EOA buyer with a local budget cap

The buyer agent signs and sends the 3-arg `buyBidClaim` from a plain EOA. It enforces `maxAskPrice`, a local
budget cap, exact-ask slippage, self-purchase protection, the expected CCA, and on-chain bid policy checks before
signing. This keeps the execution path deterministic and compatible with canonical CCA auctions.

## D7 — Security review gates

Before submission, C1–C5 and X1 were fixed and covered by regression tests: CCA allowlisting,
burn-before-payout, safe ERC-20 transfers, Permit2 funding, ERC-721 receiver validation, and
listing invalidation. The audit regression suite must remain green in CI.

## D8 — Transparent demo deployment

The Sepolia addresses in the README are the fresh post-hardening demo deployment. The machine-readable
proof in `deployments/sepolia.json` records three bids, a mid-auction trade between distinct wallets,
exit + finalize, settlement events, and verified token payouts.
