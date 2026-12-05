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
- `finalize()` reads `tokensFilled` **after** exit and **before** claim as a verification, not a
  computation, then sweeps `cca.token()` and `cca.currency()` to `ownerOf(tokenId)`.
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

## D6 — Bloxchain: one governed BasicAccount for the buyer agent

`BasicAccount` minted through the official `BasicFactory`; `GuardController` allowlists exactly
`(CCABidRegistry, buyBidClaim(uint256,uint256))`. The buyer agent gets one
`approve(CCABidRegistry, budgetCap)` and nothing else.

Drop ParticleCS if the scoped buyer call cannot be demonstrated within 4 hours of starting it.

## D7 — Parametric facts pinned by the spike

| Fact | Value | Consequence |
|---|---|---|
| `timeLockPeriodSec` minimum | `86400` | any smaller value reverts `InvalidTimeLockPeriod` |
| Guard rejection error | `ResourceNotFound(bytes32)` | unregistered selector; not `NoPermission` |
| Sepolia factory gas overlay | `100_000_000` | Anvil needs `--enable-tx-gas-limit --gas-limit 200000000` |
| Fork block used for spike | `12266389` | public RPC dropped blocks without pinning |

## D8 — ParticleCS dropped (Uniswap-only submission)

After a 60-minute timebox on the Bloxchain `GuardController` allowed-path, the guard policy
installs via meta-tx but `requestAndApproveExecution` still rejects the broadcaster with
`NoPermission` for a runtime-registered selector. Per blueprint §8 ("if autonomous scoped
execution cannot be made green in 4 hours, drop ParticleCS"), the submission is Uniswap-only:

- The buyer agent signs and sends `buyBidClaim` from a plain EOA with a local budget cap.
- The GuardController allowed/rejected demo is **not** part of the working path or the video.
- Findings are preserved in `FEEDBACK.md` for the Bloxchain builder feedback form.

Rationale: Core contracts + 20 fork tests + 26 audit regression tests are green; spending the
remaining budget on a guard integration that the protocol itself makes hard to configure would
risk the working demo.
