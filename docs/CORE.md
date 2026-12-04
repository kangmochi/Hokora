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
- `finalize` claims if the CCA still owes a fill, sweeps the pod's whole token + currency balance
  to `ownerOf(tokenId)` read at execution time, then burns. Latest holder always wins.
- `withdraw` is the refund path for an auction that never graduated.

## Gas / size

| Contract | deployed bytes |
|---|---|
| `CCABidRegistry` | 11,597 |
| `BidPod` | 6,436 |
| `CCABidVaultFactory` | 182 |

Both sit under the 24,576-byte limit, leaving room for the agents' hooks.

## Test status — fork suite `contracts/test/HokoraCore.t.sol`

**18 / 18 green.**

```bash
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts && forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"
```

Fixture mirrors the upstream CCA harness (`AuctionBaseTest`): 1000e18 supply, 100-block auction,
1%/block feasibility, floor `1000<<96`, tick spacing `100<<96`, with `tickNumberToPriceX96` and
`inputAmountForTokens` copied verbatim so clearing-price geometry matches the protocol's own tests.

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
| 18 | list-then-transfer: purchase reverts (`ListingSuperseded`) |

## Security fixes from the audit

1. **Exit griefing (critical).** `BidPod.exit` is now `onlyRegistry`, so an outsider cannot flip
   `exited` and strand the claim. If the CCA already shows `exitedBlock != 0` (an outsider called
   `exitBid`/`exitPartiallyFilledBid` directly, possibly then claiming), the pod skips the CCA call
   and caches whatever remains — `tokensFilled` may legitimately be 0.
2. **Stale listing.** `Claim` records the listing `seller`; `buyBidClaim` requires
   `ownerOf(tokenId) == seller` (`ListingSuperseded`). The seller is cleared on purchase, cancel,
   exit and withdraw. `cancelListing` requires the claim to be `Active`.

## Notable design corrections found while building

1. **Pods must be payable.** The CCA refunds native currency to `bid.owner`; without a `receive()`
   every refund reverts (`NativeTransferFailed`).
2. **No `_beforeTokenTransfer` settlement guard.** It also blocks the registry's own atomic
   transfer inside `buyBidClaim`; `nonReentrant` already covers the attack (test 13 passes).
3. **Escrow lives at the CCA, not the pod.** `createPodAndBid` submits the bid in the same call,
   so a pod balance would be a bug (test 01 asserts this).
4. **Partial-fill geometry.** A bid is only partially filled when a larger-notional bid sits at a
   *higher* tick; two bids at the same tick produce a full fill for one of them.
