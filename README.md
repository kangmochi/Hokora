![Hokora banner](assets/brand/banner-github.jpg)

# Hokora

Secondary market for **transferable claims on locked CCA bids**.

Every bid on a Uniswap Continuous Clearing Auction becomes a `BidPod` clone that owns the bid.
The pod issues a claim through a single `CCABidRegistry` ERC-721 collection, so a claim can be
traded while the auction is still running. After settlement the current claim holder receives
the tokens and/or refund.

> **Status:** live on Ethereum Sepolia. Core contracts + 19 fork tests are green, and the full
> deterministic E2E fixture completed on-chain. ParticleCS was dropped; this submission is
> Uniswap-only (see [`docs/DECISIONS.md`](docs/DECISIONS.md)).

## Live Sepolia deployment

| Contract | Address | Explorer |
|---|---|---|
| CCABidVaultFactory | [`0xd530740eF655684c6F68816406Bd11a7Ff9Aa447`](https://sepolia.etherscan.io/address/0xd530740eF655684c6F68816406Bd11a7Ff9Aa447) | Etherscan |
| CCABidRegistry | [`0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3`](https://sepolia.etherscan.io/address/0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3) | Etherscan |
| BidPod implementation | [`0x37B013aae506d7D28c89B566B1ccf55E125Ff77a`](https://sepolia.etherscan.io/address/0x37B013aae506d7D28c89B566B1ccf55E125Ff77a) | Etherscan |
| DemoToken | [`0xD64607D2fBC8B4761F04964C18850CB8D5B1d732`](https://sepolia.etherscan.io/address/0xD64607D2fBC8B4761F04964C18850CB8D5B1d732) | Etherscan |
| CCA auction | [`0x6a8ACEa22D75BBEB7CC5CFa73140f9f6952a3289`](https://sepolia.etherscan.io/address/0x6a8ACEa22D75BBEB7CC5CFa73140f9f6952a3289) | Etherscan |

Auction window: start block **12267450**, end block **12267490**, claim block **12267495**.

### E2E proof

- 3 bids: two claims through the registry + one rival bid directly on the CCA.
- 2 listings and 1 purchase happened **before** the auction ended:
  `tradeBlock 12267473 < endBlock 12267490` (`midAuction: true`).
- Buyer `0x352F4a732f4B479b2C3f769EB3f9f2cb388729c5` is different from seller
  `0xE31f2ce6f2e3F483fF704fbA5aba3D9765c0485d`.
- Both claims reached `Settled` (state 3) after `exit` + `finalize`.
- Buyer and seller each received `27027027027027027027027` demo tokens.

Full machine-readable record, including all 19 transaction hashes, block numbers and Etherscan
links: [`deployments/sepolia.json`](deployments/sepolia.json).

### Key transaction links

| Step | Sepolia Etherscan |
|---|---|
| Deploy factory + registry + pod implementation | [tx](https://sepolia.etherscan.io/tx/0x078ad201b131fd01c5e9b31cf78cf3e4b0958556e4ef0bd41818be140aa2e976) |
| Deploy demo token | [tx](https://sepolia.etherscan.io/tx/0xc7d2efb8f95f8fe4017027f23db7ade5230a9d584055c3283c090ee7d3f51ac9) |
| Create CCA auction | [tx](https://sepolia.etherscan.io/tx/0x2e020825fa7809194f6332ec6c7464a203ae567f500bdd4e7f781769ca6cca56) |
| Fund auction + `onTokensReceived` | [fund](https://sepolia.etherscan.io/tx/0xb4ccc29d5cd7844dd5c7cad944f3263de377131912b7ed512d941d74e32f3acb) · [confirm](https://sepolia.etherscan.io/tx/0x46730a7514e64a8f04bb19d5c3cf2d71dcce78879f664509d34a1ab67bcf6fb5) |
| Bid A / create claim 1 | [tx](https://sepolia.etherscan.io/tx/0x81fbc8c3886693767d1a31a5779cecb1d30b7aac28aabf8f78e870c9ebe693d7) |
| Bid B / create claim 2 | [tx](https://sepolia.etherscan.io/tx/0x26bb058cc7063d671f5230e885ec16e41e3bdf6b2ca264a730deaf26541f4606) |
| Rival bid C | [tx](https://sepolia.etherscan.io/tx/0x6bd9714c934e0a4767eecadd1a717089ddae536dc695aea77435a1628dcc7274) |
| List claim A / B | [A](https://sepolia.etherscan.io/tx/0xfb82e76de55ccda6c8ca97bc93c2a6b96a62795381345dced670c1f5b7505c7a) · [B](https://sepolia.etherscan.io/tx/0xcf029f6eb5bdd3a12cfd60fbf1092e73346e165fed5a9ab89d1a45db8046f76c) |
| Buy claim A mid-auction | [tx](https://sepolia.etherscan.io/tx/0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717) |
| Exit A / B | [A](https://sepolia.etherscan.io/tx/0x5548e9bf59888e5c7d8500873a62686f52bcec7fe338077b74898b463783bb22) · [B](https://sepolia.etherscan.io/tx/0x99832f668f6c79ad20e3ee5d2186c0ff600ceb10d9feb40de220073887f3bd0b) |
| Finalize A / B | [A](https://sepolia.etherscan.io/tx/0xf95e8a8a6241502ea8ee981d004e9bca042f7c3c0ec1b9a3ca9d9200c5aa21e4) · [B](https://sepolia.etherscan.io/tx/0x0bfb768265a41f76301f363e253fef2a96de34d2efc47fed9f2c9c3007eecda1) |

## Layout

```text
contracts/          Foundry workspace (canonical CCA v2.1.0 as a lib; no protocol fork)
  src/              CCABidRegistry, BidPod, CCABidVaultFactory, ERC721Minimal
  test/             19 fork tests, including the audit's griefing/stale-listing cases
  script/           Deploy.s.sol + Smoke.s.sol
agents/             seller / buyer / settlement agents + E2E fixture (deterministic TS)
web/                minimal demo UI (next)
assets/brand/       official Hokora banner, logos and favicon
spikes/             C1/C2 spike records (Bloxchain parked)
docs/               SPIKE.md, DECISIONS.md, eligibility.md, AI_ATTRIBUTION.md
deployments/        live Sepolia addresses + tx ledger
```

## Reproduce

```bash
# Dependencies (pins CCA v2.1.0 over HTTPS)
bash install.sh

# 19/19 fork tests
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts && forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"

# Agents
cd ../agents && npm install && npx tsc --noEmit
```

## Design constraints discovered by the spike

- The pod is the CCA bid `owner`; `claimTokens` is permissionless and pays the **bid owner**,
  never the caller — so an outsider triggering exit/claim cannot steal anything.
- `bids(bidId).tokensFilled` is `0` until `exitBid`/`exitPartiallyFilledBid` runs. It is read
  once, after exit and before claim, to verify settlement. The pod does **no** fill math.
- Listings use a fixed `askPrice`; trading does not depend on fill state.
- Off-chain signals drive the agents: `clearingPrice >= bid.maxPrice` flags an outbid/partial
  bid for listing; `CheckpointUpdated` supplies the exit hints.
- `BidPod.finalize` checkpoints internally before `claimTokens`, so settlement cannot be wedged
  by an agent forgetting the end-block checkpoint.

## Brand assets

Official assets live in [`assets/brand/`](assets/brand/): GitHub banner, light/dark logo icons,
wordmarks and favicon. File names are unchanged for direct use by the Web UI.
