<div align="center">

<img src="assets/brand/banner-github.jpg" alt="Hokora — secondary market for locked Uniswap CCA bids" width="100%">

# Hokora

**Trade locked Uniswap CCA bids before clearing.**

A secondary market for transferable claims on locked Continuous Clearing Auction bids.

[![Live App](https://img.shields.io/badge/Live%20App-Sepolia-7B61FF?style=for-the-badge&logo=vercel&logoColor=white)](https://hokora-three.vercel.app)
[![Etherscan](https://img.shields.io/badge/Sepolia-Etherscan-3C3C3D?style=for-the-badge&logo=ethereum&logoColor=white)](https://sepolia.etherscan.io/address/0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3)
[![Docs](https://img.shields.io/badge/Docs-Readme-181717?style=for-the-badge&logo=github&logoColor=white)](docs/CORE.md)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

![Solidity](https://img.shields.io/badge/Solidity-0.8.26-3631C4?logo=solidity)
![Foundry](https://img.shields.io/badge/Foundry-20%2F20%20fork%20tests-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Vercel](https://img.shields.io/badge/Deployed-Vercel-000000?logo=vercel)
[![CI](https://github.com/kangmochi/Hokora/actions/workflows/ci.yml/badge.svg)](https://github.com/kangmochi/Hokora/actions/workflows/ci.yml)

</div>

---

## What is Hokora?

Every bid on a Uniswap Continuous Clearing Auction becomes an isolated `BidPod` clone that owns the bid. The pod issues a transferable ERC-721 claim through `CCABidRegistry`, so the position can be traded while the auction is still running.

After settlement, the current claim holder receives the tokens and/or refund. Outsiders can trigger exit and claim, but funds always go to the bid owner — never the caller.

## Highlights

- **One bid, one pod:** EIP-1167 minimal-proxy isolation for every CCA bid.
- **Transferable claims:** ERC-721 claims can be listed, bought, and transferred mid-auction.
- **Griefing-resistant settlement:** permissionless exit/claim cannot steal or strand funds.
- **Deterministic agents:** TypeScript seller, buyer, and settlement agents with explicit budget caps.
- **Sepolia demo:** full on-chain E2E proof with 19 recorded transactions from the original pre-audit fixture.
- **Production-minded tests:** 20 fork tests, 26 audit regression tests, and 16 buyer policy tests covering reentrancy, stale listings, outsider exits, Permit2, and checkpoint ordering.

## Architecture

```mermaid
flowchart LR
    Bidder -->|submitBid| CCA[Uniswap CCA v2.1.0]
    CCA -->|bid owner| Pod[BidPod clone]
    Pod -->|mint claim| Registry[CCABidRegistry ERC-721]
    Registry -->|list / buy / transfer| Trader[Trader]
    Pod -->|exit + finalize| CCA
    Pod -->|tokens or refund| Holder[Current claim holder]
    Agents[Deterministic TS agents] --> Registry
    Web[React dashboard] --> Registry
```

## Sepolia demo deployment (pre-audit fixture)

> The addresses below belong to the original hackathon demo. Current `main` includes post-audit
> security fixes and has not been redeployed; this fixture is retained as reproducible E2E evidence.

| Contract | Address | Explorer |
|---|---|---|
| CCABidVaultFactory | [`0xd530740eF655684c6F68816406Bd11a7Ff9Aa447`](https://sepolia.etherscan.io/address/0xd530740eF655684c6F68816406Bd11a7Ff9Aa447) | [Etherscan](https://sepolia.etherscan.io/address/0xd530740eF655684c6F68816406Bd11a7Ff9Aa447) |
| CCABidRegistry | [`0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3`](https://sepolia.etherscan.io/address/0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3) | [Etherscan](https://sepolia.etherscan.io/address/0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3) |
| BidPod implementation | [`0x37B013aae506d7D28c89B566B1ccf55E125Ff77a`](https://sepolia.etherscan.io/address/0x37B013aae506d7D28c89B566B1ccf55E125Ff77a) | [Etherscan](https://sepolia.etherscan.io/address/0x37B013aae506d7D28c89B566B1ccf55E125Ff77a) |
| DemoToken | [`0xD64607D2fBC8B4761F04964C18850CB8D5B1d732`](https://sepolia.etherscan.io/address/0xD64607D2fBC8B4761F04964C18850CB8D5B1d732) | [Etherscan](https://sepolia.etherscan.io/address/0xD64607D2fBC8B4761F04964C18850CB8D5B1d732) |
| CCA auction | [`0x6a8ACEa22D75BBEB7CC5CFa73140f9f6952a3289`](https://sepolia.etherscan.io/address/0x6a8ACEa22D75BBEB7CC5CFa73140f9f6952a3289) | [Etherscan](https://sepolia.etherscan.io/address/0x6a8ACEa22D75BBEB7CC5CFa73140f9f6952a3289) |

Auction window: start block **12267450**, end block **12267490**, claim block **12267495**.

### E2E proof

- **3 bids:** two claims through the registry and one rival bid directly on the CCA.
- **Mid-auction trade:** `tradeBlock 12267473 < endBlock 12267490`.
- **Distinct counterparties:** buyer and seller are different wallets.
- **Settled claims:** both claims reached `Settled` after `exit` + `finalize`.
- **Payout verified:** buyer and seller each received `27027027027027027027027` demo tokens.

Full machine-readable record with all 19 transaction hashes, block numbers, and Etherscan links: [`deployments/sepolia.json`](deployments/sepolia.json).

<details>
<summary>Key Sepolia transactions</summary>

| Step | Etherscan |
|---|---|
| Deploy factory + registry + pod implementation | [tx](https://sepolia.etherscan.io/tx/0x078ad201b131fd01c5e9b31cf78cf3e4b0958556e4ef0bd41818be140aa2e976) |
| Deploy demo token | [tx](https://sepolia.etherscan.io/tx/0xc7d2efb8f95f8fe4017027f23db7ade5230a9d584055c3283c090ee7d3f51ac9) |
| Create CCA auction | [tx](https://sepolia.etherscan.io/tx/0x2e020825fa7809194f6332ec6c7464a203ae567f500bdd4e7f781769ca6cca56) |
| Buy claim A mid-auction | [tx](https://sepolia.etherscan.io/tx/0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717) |
| Finalize claim A | [tx](https://sepolia.etherscan.io/tx/0xf95e8a8a6241502ea8ee981d004e9bca042f7c3c0ec1b9a3ca9d9200c5aa21e4) |
| Finalize claim B | [tx](https://sepolia.etherscan.io/tx/0x0bfb768265a41f76301f363e253fef2a96de34d2efc47fed9f2c9c3007eecda1) |

</details>

## Stack

| Layer | Technologies |
|---|---|
| Smart contracts | Solidity 0.8.26, Foundry, canonical Uniswap CCA v2.1.0 |
| Contract tests | 20 Sepolia fork tests + 26 audit regression tests |
| Agents | TypeScript, viem, deterministic EOA signing |
| Web app | React 19, TypeScript, Vite, Tailwind CSS |
| Deployment | Ethereum Sepolia, Vercel |

## Reproduce

> Requires Git, Foundry, Node.js 20+, and npm.

```bash
git clone https://github.com/kangmochi/Hokora.git
cd Hokora

# Install pinned Foundry libraries and submodules
bash install.sh

# 20/20 fork tests
export SEPOLIA_RPC_URL=https://sepolia.gateway.tenderly.co
cd contracts
forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"

# 26/26 audit regression tests
forge test --match-path test/AuditPoC.t.sol

# Agents typecheck + 16/16 buyer policy tests
cd ../agents
npm ci
npx tsc --noEmit
npm test

# Web app
cd ../web
npm ci
npm run dev
```

The web app reads deployment defaults from `web/.env.example`. Copy it to `.env.local` only if you need to override the public Sepolia RPC or contract addresses.

## Security invariants

- `claimTokens` is permissionless but always pays the **bid owner**, never the caller.
- `createPodAndBid` only accepts CCA auctions enabled by the registry owner through `allowedAuction`.
- `finalize` and `withdraw` burn the NFT before any payout or external call (CEI), so it cannot be sold from a settlement callback.
- ERC20 bids approve canonical Permit2 and authorize the CCA before submission; token and currency payouts use `SafeTransferLib`.
- ERC-721 `safeTransferFrom` uses `call` and requires the exact `0x150b7a02` receiver selector.
- `_beforeTokenTransfer` clears `listed`, `askPrice`, and `seller`, and emits `ClaimListingCancelled` only when a listing was active.
- `BidPod.finalize` checkpoints internally before claiming, removing agent ordering dependencies.
- Every state-changing registry entrypoint is protected against reentrancy.
- Double exit and double finalize revert explicitly.
- The pod performs no fill math; settlement data comes from the canonical CCA.

## Repository map

```text
contracts/          Foundry workspace and canonical CCA v2.1.0 dependency
  src/              CCABidRegistry, BidPod, CCABidVaultFactory, ERC721Minimal
  test/             20 fork tests + 26 audit regression tests
  script/           Deploy.s.sol + Smoke.s.sol
agents/             Deterministic seller / buyer / settlement agents + E2E fixture
web/                React + Vite dashboard and landing page
assets/brand/       Official Hokora banner, logos, and favicon
docs/               Architecture, decisions, spike notes, and attribution
deployments/        Live Sepolia addresses + transaction ledger
```

## Documentation

- [Core architecture](docs/CORE.md)
- [Decisions](docs/DECISIONS.md)
- [Spike findings](docs/SPIKE.md)
- [Eligibility](docs/eligibility.md)
- [AI attribution](docs/AI_ATTRIBUTION.md)
- [Security policy](SECURITY.md)

## License

[MIT](LICENSE) © 2026 kangmochi
