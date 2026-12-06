<div align="center">

<img src="assets/brand/banner-github.jpg" alt="Hokora — secondary market for locked Uniswap CCA bids" width="100%">

# Hokora

**Trade locked Uniswap CCA bids before clearing.**

A secondary market for transferable claims on locked Continuous Clearing Auction bids.

[![Live App](https://img.shields.io/badge/Live%20App-Sepolia-7B61FF?style=for-the-badge&logo=vercel&logoColor=white)](https://hokora-three.vercel.app)
[![Etherscan](https://img.shields.io/badge/Sepolia-Etherscan-3C3C3D?style=for-the-badge&logo=ethereum&logoColor=white)](https://sepolia.etherscan.io/address/0x21fe16Ec46A39889c3ADaFcd348eC4BA866C86a5)
[![Docs](https://img.shields.io/badge/Docs-Readme-181717?style=for-the-badge&logo=github&logoColor=white)](docs/CORE.md)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

![Solidity](https://img.shields.io/badge/Solidity-0.8.26-3631C4?logo=solidity)
![Foundry](https://img.shields.io/badge/Foundry-26%2F26%20fork%20tests-brightgreen)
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
- **Sepolia demo:** full on-chain E2E proof from the post-hardening deployment with three bids, a mid-auction trade, and verified settlement payouts.
- **Production-minded tests:** 26 fork tests, 36 audit regression tests, 5 CCA spike tests, and 16 buyer policy tests covering reentrancy, stale listings, outsider exits, Permit2, and checkpoint ordering.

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

## Sepolia demo deployment

The current deployment includes the C1–C5/X1 hardening, expected-CCA purchases, and fresh E2E evidence.

| Contract | Address | Explorer |
|---|---|---|
| CCABidVaultFactory | [`0xa89b423B3eED449258Cad11dc6C58Be433182884`](https://sepolia.etherscan.io/address/0xa89b423B3eED449258Cad11dc6C58Be433182884) | [Etherscan](https://sepolia.etherscan.io/address/0xa89b423B3eED449258Cad11dc6C58Be433182884) |
| CCABidRegistry | [`0x21fe16Ec46A39889c3ADaFcd348eC4BA866C86a5`](https://sepolia.etherscan.io/address/0x21fe16Ec46A39889c3ADaFcd348eC4BA866C86a5) | [Etherscan](https://sepolia.etherscan.io/address/0x21fe16Ec46A39889c3ADaFcd348eC4BA866C86a5) |
| BidPod implementation | [`0x6D1bd012C69d8E74de4144226cB1e72572AB357F`](https://sepolia.etherscan.io/address/0x6D1bd012C69d8E74de4144226cB1e72572AB357F) | [Etherscan](https://sepolia.etherscan.io/address/0x6D1bd012C69d8E74de4144226cB1e72572AB357F) |
| DemoToken | [`0x68B50547C2ae2AFD9Dfa9294Ec89f5EA60C53281`](https://sepolia.etherscan.io/address/0x68B50547C2ae2AFD9Dfa9294Ec89f5EA60C53281) | [Etherscan](https://sepolia.etherscan.io/address/0x68B50547C2ae2AFD9Dfa9294Ec89f5EA60C53281) |
| CCA auction | [`0x8086B1de9c37FFA46825283040358Cb459eD009C`](https://sepolia.etherscan.io/address/0x8086B1de9c37FFA46825283040358Cb459eD009C) | [Etherscan](https://sepolia.etherscan.io/address/0x8086B1de9c37FFA46825283040358Cb459eD009C) |

Source code has matching runtime and creation bytecode on Sourcify for the
[factory](https://repo.sourcify.dev/11155111/0xa89b423B3eED449258Cad11dc6C58Be433182884),
[registry](https://repo.sourcify.dev/11155111/0x21fe16Ec46A39889c3ADaFcd348eC4BA866C86a5), and
[BidPod implementation](https://repo.sourcify.dev/11155111/0x6D1bd012C69d8E74de4144226cB1e72572AB357F).

Auction window: start block **12279857**, end block **12279897**, claim block **12279902**.

### E2E proof

- **3 bids:** two claims through the registry and one rival bid directly on the CCA.
- **Mid-auction trade:** `tradeBlock 12279863 < endBlock 12279897`.
- **Distinct counterparties:** buyer and seller are different wallets.
- **Settled claims:** both claims reached `Settled` after `exit` + `finalize`.
- **Payout verified:** buyer and seller each received `25641025641025641025641` demo tokens.

Full machine-readable record with all 19 transaction hashes, block numbers, and Etherscan links: [`deployments/sepolia.json`](deployments/sepolia.json).

<details>
<summary>Key Sepolia transactions</summary>

| Step | Etherscan |
|---|---|
| Deploy factory + registry + pod implementation | [tx](https://sepolia.etherscan.io/tx/0xac9cef982b01225984f898738379aea7a1d39fcad08ee480bf3e9720a2c73eed) |
| Deploy demo token | [tx](https://sepolia.etherscan.io/tx/0xc75c91fc2fc7ba0dab33f24d76cf3363cb6837cfb2bbb64047b8240e32682268) |
| Create CCA auction | [tx](https://sepolia.etherscan.io/tx/0xdcf6df7d40782d08ff68ebec39148ba6cd3b8353e89675835a3d14b4c59c3286) |
| Buy claim A mid-auction | [tx](https://sepolia.etherscan.io/tx/0x92ad9bc6e2b2e6435d8a13b93fe42c3c9238f41ad7f0f7f8ac7443ec4abe3a9a) |
| Finalize claim A | [tx](https://sepolia.etherscan.io/tx/0x285c763817597f58ae5175c3c5004d4d45344dc0e99a3ed2114da5b0bd7a6240) |
| Finalize claim B | [tx](https://sepolia.etherscan.io/tx/0x479925cd649de47308bf79844ee4a3ff6799e5fcd68fa21ec9840f1dbc89028d) |

</details>

## Stack

| Layer | Technologies |
|---|---|
| Smart contracts | Solidity 0.8.26, Foundry, canonical Uniswap CCA v2.1.0 |
| Contract tests | 26 Sepolia fork tests + 36 audit regression tests + 5 CCA spike tests |
| Agents | TypeScript, viem, deterministic EOA signing |
| Web app | React 19, TypeScript, Vite, Tailwind CSS |
| Deployment | Ethereum Sepolia, Vercel |

## Reproduce

> Requires Git, Foundry, Node.js 20+, and npm.

```bash
git clone https://github.com/kangmochi/Hokora.git
cd Hokora

# Install pinned Foundry libraries
bash install.sh

# 26/26 fork tests
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts
forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"

# 5/5 CCA spike tests
forge test --match-path test/HokoraSpike.t.sol --fork-url "$SEPOLIA_RPC_URL"

# 36/36 audit regression tests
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
  test/             26 fork tests + 36 audit regressions + 5 CCA spike tests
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
