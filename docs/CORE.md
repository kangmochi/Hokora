# Core contracts — implementation status

`CCABidRegistry.sol`, `BidPod.sol`, `CCABidVaultFactory.sol`, `ERC721Minimal.sol`.
Canonical Uniswap CCA v2.1.0 is consumed as a dependency and never modified.

## State machine (blueprint v2.1 §3.2)

```
Claim:  Active --exit()--> ExitedAwaitingClaim --finalize()--> Settled
        Active --withdraw()--> Refunded        (auction ended, never graduated)
Pod:    Active --exit()--> Exited --finalize()--> Finalized
```

- `exit` performs only the CCA exit and reads `tokensFilled` once, after exit and before claim.
  The NFT is never burned here.
- `finalize` captures the current holder, marks the claim `Settled`, burns the NFT, and only then
  calls the pod to claim and sweep tokens + currency to that holder. Latest holder wins, and the
  NFT cannot be sold from a payout callback.
- `withdraw` is the refund path for an auction that never graduated. It captures the holder, marks
  the claim `Refunded`, burns the NFT, then performs the CCA exit and refund payout.

## Gas / size

| Contract | deployed bytes |
|---|---|
| `CCABidRegistry` | 9,214 |
| `BidPod` | 4,901 |
| `CCABidVaultFactory` | 610 |

All sit under the 24,576-byte limit, leaving room for the agents' hooks.

## Test status

- Fork suite `contracts/test/HokoraCore.t.sol`: **26 / 26 green**.
- Audit regression suite `contracts/test/AuditPoC.t.sol`: **36 / 36 green**.
- CCA spike suite `contracts/test/HokoraSpike.t.sol`: **5 / 5 green**.
- Buyer policy suite `agents/src/buyerPolicy.test.ts`: **16 / 16 green**.

```bash
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts
forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"
forge test --match-path test/HokoraSpike.t.sol --fork-url "$SEPOLIA_RPC_URL"
forge test --match-path test/AuditPoC.t.sol

cd ../agents
npm test
npx tsc --noEmit
```

The fork fixture mirrors the upstream CCA harness (`AuctionBaseTest`): 1000e18 supply, 100-block
auction, 1%/block feasibility, floor `1000<<96`, tick spacing `100<<96`, with
`tickNumberToPriceX96` and `inputAmountForTokens` copied verbatim so clearing-price geometry
matches the protocol's own tests. Fork tests use the latest Sepolia block by default; set
`FORK_BLOCK` to pin a specific archived block.

| # | Scenario |
|---|---|
| 01 | createPodAndBid mints claim, pod owns the CCA bid, escrow sits at the CCA |
| 02 | list / cancelListing with ownership + Active checks |
| 03 | buyBidClaim atomic (currency -> seller, NFT -> buyer) |
| 04 | buyBidClaim slippage cap |
| 05 | claim traded twice before settlement |
| 06 | `exitBid` full-fill (claim bid strictly above clearing) |
| 07 | `exitPartiallyFilledBid` outbid/partial path |
| 08 | failed auction -> withdraw refunds and burns |
| 09 | finalize before claimBlock reverts |
| 10 | outsider drives the registry exit, holder still settles |
| 11 | outsider exit + claim before finalize: everything swept to the holder |
| 12 | double finalize reverts |
| 13 | reentrancy via the receive hook blocked |
| 14 | duplicate exit reverts |
| 15 | outsider calling `pod.exit` directly reverts (`OnlyRegistry`) |
| 16 | outsider exits at the CCA first (both exit functions); registry path still settles |
| 17 | outsider exit + claim at the CCA; finalize sweeps the pod to the holder |
| 18 | list-then-transfer: purchase reverts (`ClaimNotListed`) |
| 19 | finalize is self-sufficient without a manual checkpoint |
| 20 | ERC20 currency bid through canonical Permit2 on Sepolia |
| 21 | compliant ERC-721 receiver succeeds; empty/wrong fallback reverts `InvalidReceiver` |
| 22 | `finalize` payout callback cannot re-enter transfer or approval |
| 23 | `withdraw` refund callback cannot re-enter transfer or approval |
| 24 | mid-auction exit is owner-only; post-end exit remains permissionless |
| 25 | post-end exit succeeds without a prior manual checkpoint |
| 26 | 3-arg `buyBidClaim` rejects the wrong expected CCA |

`AuditPoC.t.sol` covers the confirmed audit findings C1–C5 and X1, including fake-CCA rejection,
settle-then-sell attempts, no-return ERC20 settlement, ERC-721 receiver callbacks, stale-listing
round-trips, allowlist revocation, and ERC20 marketplace purchases.

## Security fixes from the audit

1. **C1 — Permit2 for ERC20 bids.** `BidPod` approves canonical Permit2 and authorizes the CCA
   before `submitBid`; ERC20 currency no longer reverts because the CCA pulls through Permit2.
2. **C2 — CCA allowlist.** `createPodAndBid` requires `allowedAuction(cca)`. Only the deploying
   Hokora factory owner can update the allowlist; fake or revoked auctions cannot create claims.
3. **C3 — burn before payout.** `finalize` and `withdraw` burn the NFT before any payout/external
   call, closing the settle-then-sell reentrancy window.
4. **C4 — ERC-721 receiver validation.** Both `safeTransferFrom` overloads use `call` and require
   the exact `0x150b7a02` return selector.
5. **C5 — listing invalidation.** `_beforeTokenTransfer` clears `listed`, `askPrice`, and `seller`
   on every transfer and emits `ClaimListingCancelled` only when a listing was previously active.
6. **X1 — safe ERC20 transfers.** Token and currency payouts use `SafeTransferLib`, so USDT-style
   no-return tokens settle instead of locking funds.
7. **Exit griefing.** `BidPod.exit` remains `onlyRegistry`; an outsider cannot flip `exited` and
   strand the claim. If the CCA already shows `exitedBlock != 0`, the pod skips the duplicate CCA
   call and caches whatever remains.

## Notable design corrections found while building

1. **Pods must be payable.** The CCA refunds native currency to `bid.owner`; without a `receive()`
   every refund reverts (`NativeTransferFailed`).
2. **`_beforeTokenTransfer` is a listing hook, not a settlement guard.** It clears stale listing
   state and emits the cancellation event. `nonReentrant` protects registry entrypoints, while
   burn-before-payout protects settlement callbacks.
3. **Escrow lives at the CCA, not the pod.** `createPodAndBid` submits the bid in the same call,
   so a pod balance would be a bug (test 01 asserts this).
4. **Partial-fill geometry.** A bid is only partially filled when a larger-notional bid sits at a
   *higher* tick; two bids at the same tick produce a full fill for one of them.
