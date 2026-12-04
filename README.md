# Hokora

Secondary market for **transferable claims on locked CCA bids**.

Every bid on a Uniswap Continuous Clearing Auction becomes a `BidPod` clone that owns the bid.
The pod issues a claim through a single `CCABidRegistry` ERC-721 collection, so a claim can be
traded while the auction is still running. After settlement the current claim holder receives
the tokens and/or refund.

> Status: **spike gate (C1/C2)**. Contracts in `contracts/src` are not written yet — the
> gate must be green first. See [`docs/SPIKE.md`](docs/SPIKE.md).

## Layout

```text
contracts/          Foundry workspace (CCA v2.1.0 as a lib; no protocol fork)
  src/              CCABidRegistry, BidPod, CCABidVaultFactory   (todo)
  test/             HokoraSpike.t.sol — C1 gate, runs on a Sepolia fork
agents/             seller / buyer / settlement agents (deterministic, ts)
web/                minimal demo UI
spikes/c2-bloxchain/ Bloxchain guard spike (Anvil Sepolia fork, default anvil keys)
docs/               SPIKE.md, DECISIONS.md, eligibility.md, AI_ATTRIBUTION.md
```

## Reproduce

```bash
# C1 — CCA mechanics on forked Sepolia
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts && forge test --match-path test/HokoraSpike.t.sol --fork-url "$SEPOLIA_RPC_URL"

# C2 — Bloxchain guard, allowed vs rejected
anvil --fork-url "$SEPOLIA_RPC_URL" --fork-block-number 12266389 --port 8545 \
  --gas-limit 200000000 --enable-tx-gas-limit --disable-code-size-limit
cd spikes/c2-bloxchain && npm i && node spike-c2.mjs
```

## Design constraints discovered by the spike

- The pod is the CCA bid `owner`; `claimTokens` is permissionless and pays the **bid owner**,
  never the caller — so an outsider triggering exit/claim cannot steal anything.
- `bids(bidId).tokensFilled` is `0` until `exitBid`/`exitPartiallyFilledBid` runs. It is read
  once, after exit and before claim, to verify settlement. The pod does **no** fill math.
- Listings use a fixed `askPrice`; trading does not depend on fill state.
- Off-chain signals drive the agents: `clearingPrice >= bid.maxPrice` flags an outbid/partial
  bid for listing; `CheckpointUpdated` supplies the exit hints.

## Network

Ethereum Sepolia. Canonical Uniswap CCA v2.1.0 — the protocol is never forked.
