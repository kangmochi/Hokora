# Hokora — CCA Spike Log

The initial spike validated the pod-as-bid-owner design against **canonical, unmodified** Uniswap
CCA v2.1.0 on forked Sepolia state.

## Environment

| Item | Value |
|---|---|
| Foundry | 1.10.1 (`forge`, `cast`, `anvil`, `solc` 0.8.26) |
| CCA | `Uniswap/continuous-clearing-auction` @ `v2.1.0` |
| Fork source | Sepolia via `https://sepolia.gateway.tenderly.co`, pinned to block `12266389` |

Reproduce:

```bash
export SEPOLIA_RPC_URL=https://sepolia.gateway.tenderly.co
cd contracts
forge test --match-path test/HokoraSpike.t.sol --fork-url "$SEPOLIA_RPC_URL"
```

## C1 — CCA mechanics (pod as bid owner)

`5/5` passing. Canonical CCA v2.1.0 code deployed onto forked Sepolia state.

| Test | Proves |
|---|---|
| `test_P1_podIsBidOwner` | `submitBid(..., _owner = pod)` records the pod as `bid.owner` |
| `test_P2_external_exit_then_permissionless_claim` | an outsider calls `exitPartiallyFilledBid`; payout does not depend on caller; `claimTokens` is permissionless and tokens land in the pod |
| `test_P3_external_exit_plus_claim_before_finalize` | outsider exits and claims before settlement: pod receives tokens, outsider gets nothing, no residue at the CCA |
| `test_P4_settlement_ordering_guards` | claim before exit reverts; `tokensFilled` becomes readable only after exit; a second exit cannot double-settle |
| `test_P5_failed_auction_refunds_to_pod` | a non-graduating auction refunds currency to the pod |

### Facts that shaped the design

1. `bids(bidId).tokensFilled` is `0` until exit, so the pod reads it after exit and before claim
   without reimplementing CCA fill math.
2. Secondary-market trading needs no fill data: listings carry a fixed `askPrice`.
3. Outbid/partial detection is an off-chain signal comparing the latest checkpoint clearing price
   with `bid.maxPrice`.
4. Settlement hints come from `CheckpointUpdated` events and are passed into `exit`.
5. `exitPartiallyFilledBid` handles outbid bids; `exitBid` applies only when the bid max price is
   strictly above clearing.
6. A bid only accrues fills for the share of the auction it was alive for.
7. `claimBlock` must be reached and the end block checkpointed before claiming.

## Verdict

**PASS.** Pod-as-owner, external exit/claim reconciliation, ordering guards, and failed-auction
refunds behave as designed. The spike uses only canonical CCA code and public fork state.
