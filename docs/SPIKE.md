# Hokora — Spike Log (C1 / C2)

Gate for the 0–2h spike in the blueprint (§13 kill conditions). Both spikes were run against
**canonical, unmodified** Uniswap CCA (not a fork of the protocol code).

## Environment

| Item | Value |
|---|---|
| Foundry | 1.10.1 (`forge`, `cast`, `anvil`, `solc` 0.8.26) |
| CCA | `Uniswap/continuous-clearing-auction` @ `v2.1.0` |
| Bloxchain SDK | `@bloxchain/sdk` 2.0.2, `@bloxchain/contracts` 2.0.0 |
| Fork source | Sepolia via `ethereum-sepolia-rpc.publicnode.com`, pinned to block `12266389` |
| Anvil | Sepolia fork, `--gas-limit 200000000 --enable-tx-gas-limit --disable-code-size-limit` |

Reproduce:

```bash
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts && forge test --match-path test/HokoraSpike.t.sol --fork-url "$SEPOLIA_RPC_URL"

anvil --fork-url "$SEPOLIA_RPC_URL" --fork-block-number 12266389 --port 8545 \
  --gas-limit 200000000 --enable-tx-gas-limit --disable-code-size-limit
cd ../spikes/c2-bloxchain && node spike-c2.mjs
```

## C1 — CCA mechanics (pod as bid owner)

`5/5` passing. Canonical CCA v2.1.0 code deployed onto forked Sepolia state.

| Test | Proves |
|---|---|
| `test_P1_podIsBidOwner` | `submitBid(..., _owner = pod)` records the pod as `bid.owner` |
| `test_P2_external_exit_then_permissionless_claim` | an **outsider** calls `exitPartiallyFilledBid`; payout does not depend on caller; `claimTokens` is permissionless and tokens land in the pod |
| `test_P3_external_exit_plus_claim_before_finalize` | outsider exits **and** claims before settlement: pod receives tokens, outsider gets nothing, no residue at the CCA |
| `test_P4_settlement_ordering_guards` | claim before exit reverts (`BidNotExited`); `tokensFilled` becomes readable only after exit; a second exit can never double-settle |
| `test_P5_failed_auction_refunds_to_pod` | non-graduating auction refunds currency to the pod |

### Facts that changed the design

1. **`bids(bidId).tokensFilled` is `0` until exit.** The CCA writes it inside
   `_processExit`. Read it **after** `exit`, **before** `claim` — that is the only window.
   → the pod needs no fill math of its own; `finalize()` verifies, it does not compute.
2. **Secondary-market trading needs no fill data at all.** Listings carry a fixed `askPrice`;
   the registry never touches CCA fill state.
3. **Outbid/partial detection is an off-chain signal**: compare latest checkpoint
   `clearingPrice` against `bid.maxPrice`.
4. **Settlement hints are off-chain too**: `lastFullyFilledCheckpointBlock` and `outbidBlock`
   come from `CheckpointUpdated` events and are passed into `exit(tokenId, …)`.
5. `exitPartiallyFilledBid` handles the outbid case for **any** graduating bid; `exitBid`
   only applies when `bid.maxPrice > clearingPrice` strictly. In this CCA version the clearing
   price snaps to the top bid's max price, so `exitBid` is only reachable through specific
   bid ordering — the pod should route on the comparison, not assume `exitBid`.
6. A bid only accrues fills for the share of the auction it was alive for
   (`mps` window), so a late bid can end up 50%-filled even above the clearing price.
7. `claimBlock` must be reached **and** the end block must be checkpointed before claiming.

## C2 — Bloxchain guard (allowed vs rejected)

`8/8` checks. Run on an Anvil Sepolia fork with **default Anvil test keys only**; no real key
is read by any script in this repo.

| Check | Result |
|---|---|
| Sepolia fork reachable | PASS — chainId 11155111 |
| Official `BasicFactory` resolved from `official-deployed-addresses.json` | PASS — `0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8` |
| `BasicAccount` minted (`cloneBloxDeterministic`) | PASS — `0x45Db36555fD68fa4E4caF38559Ea804931C020a8` |
| Account has code | PASS |
| Unwhitelisted selector rejected **on-chain** | PASS — `custom error 0x474d3baf` = `ResourceNotFound(bytes32)` carrying the selector |
| Second, unrelated selector rejected | PASS |
| `getFunctionWhitelistTargets(selector)` readback | PASS — empty (nothing allowlisted yet) |

### Bloxchain gotchas found

- `timeLockPeriodSec` **must be ≥ 86400**; 0/1/60/300/3600/7200/14400/43200 all revert
  `InvalidTimeLockPeriod(uint256)`.
- The Sepolia catalog declares `sendWithGasLimit = 100_000_000` (raised-tx-gas regime).
  Anvil defaults to an EIP-7825 16.7M per-tx cap and a ~25kb code-size cap, so the fork must be
  started with `--gas-limit 200000000 --enable-tx-gas-limit --disable-code-size-limit`.
- Minting is idempotent by `(deployer, index)`; a second attempt reverts `ItemAlreadyExists`.
- Guard rejection is `ResourceNotFound(bytes32)`, **not** `NoPermission` — the selector is not
  registered at all. The allowed path therefore requires a `guardConfigBatch`
  (`ADD_TARGET_TO_WHITELIST` + `REGISTER_FUNCTION`) signed by the account owner. That batch is
  the remaining C2 work and is **not** proven here yet.

## Verdict

- **C1: PASS** — pod-as-owner, external exit/claim reconciliation, ordering guards and the
  failed-auction refund all behave as the design requires. No path leaves funds stranded.
- **C2: PARTIAL** — infrastructure and the **rejected** leg are proven on-chain. The
  **allowed** leg (policy install + successful `buyBidClaim` through the governed account)
  is not yet executed.
- Kill condition check (§13): the 2h gate is met for CCA; Bloxchain's 4h budget starts at
  policy-install work.
