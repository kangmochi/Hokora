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

**7 / 14 green.** Run with:

```bash
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts && forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"
```

| # | Scenario | Status |
|---|---|---|
| 01 | createPodAndBid mints claim, pod owns the CCA bid | PASS |
| 02 | list / cancelListing with ownership checks | PASS |
| 03 | buyBidClaim atomic (currency -> seller, NFT -> buyer) | PASS |
| 04 | buyBidClaim slippage cap | PASS |
| 05 | claim transfers before settlement (traded twice) | PASS |
| 06 | `exitBid` full-fill path (claim bid strictly above clearing) | FAIL — see below |
| 07 | `exitPartiallyFilledBid` outbid path | FAIL — see below |
| 08 | failed auction -> withdraw refunds and burns | PASS |
| 09 | finalize before claimBlock reverts | FAIL — blocked by 06/07 |
| 10 | outsider performs exit, holder still settles | FAIL — blocked by 06/07 |
| 11 | outsider exit + claim before finalize, no funds stranded | FAIL — blocked by 06/07 |
| 12 | double finalize reverts | FAIL — blocked by 06/07 |
| 13 | reentrancy via receive hook blocked | PASS |
| 14 | duplicate exit reverts | FAIL — blocked by 06/07 |

### The open issue: CCA clearing-price geometry

Tests 06-07, and everything downstream of them, need a graduated auction where
`bid.maxPrice > clearingPrice` for one bid and `bid.maxPrice <= clearingPrice` for another.

In this CCA build the clearing price tracks the **highest bid's max price** and stays at the
floor unless a bid's notional covers the full supply value. Across ~12 calibration geometries
(staircases, late bids, rival-first vs claim-first ordering, amounts up to 6x the supply value)
the clearing price always landed exactly on the top bid's max price, so `exitBid`'s strict
`maxPrice > clearingPrice` precondition was never satisfied.

This is a **test-construction problem, not a contract bug**: the registry correctly routes to
`exitPartiallyFilledBid` when `maxPrice <= clearingPrice` (verified: `CannotExitBid` only appears
in the `exitBid` branch). The next step is to mirror the upstream fixture that produces a diverging
clearing price (`test_exitBid_succeeds` in the CCA repo builds it with `tickNumberToPriceX96`
steps and `inputAmountForTokens`), rather than hand-rolled ETH amounts.

## Notable design corrections found while building

1. **Pods must be payable.** The CCA refunds native currency to `bid.owner`; without
   `receive()` every refund reverts (`NativeTransferFailed`).
2. **No `_beforeTokenTransfer` settlement guard.** It also blocks the registry's own atomic
   transfer inside `buyBidClaim`; `nonReentrant` already covers the attack (test 13 passes).
3. **Escrow lives at the CCA, not the pod.** `createPodAndBid` submits the bid in the same call,
   so the pod holding a balance would be a bug, not a feature (test 01 asserts this).
