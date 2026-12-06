<div align="center">

<img src="assets/brand/banner-github.jpg" alt="Hokora — secondary market for locked Uniswap CCA bids" width="100%">

# Hokora

**Trade locked Uniswap CCA bids before clearing.**

A secondary market for transferable claims on locked Continuous Clearing Auction bids.

[![Live App](https://img.shields.io/badge/Live%20App-Sepolia-7B61FF?style=for-the-badge&logo=vercel&logoColor=white)](https://hokora-three.vercel.app)
[![Etherscan](https://img.shields.io/badge/Sepolia-Etherscan-3C3C3D?style=for-the-badge&logo=ethereum&logoColor=white)](https://sepolia.etherscan.io/address/0xa78CB01CE87a1156B26196440222ED32Ef9C09F2)
[![Docs](https://img.shields.io/badge/Docs-Readme-181717?style=for-the-badge&logo=github&logoColor=white)](docs/CORE.md)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

![Solidity](https://img.shields.io/badge/Solidity-0.8.26-3631C4?logo=solidity)
![Foundry](https://img.shields.io/badge/Foundry-27%2F27%20fork%20tests-brightgreen)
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
- **Production-minded tests:** 27 fork tests, 44 audit regression tests, 5 CCA spike tests, and 16 buyer policy tests covering reentrancy, stale listings, outsider exits, Permit2, checkpoint ordering, and ERC-721 transfer authorization.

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

The current deployment includes the C1–C5/CRIT-01/X1–X2 hardening, expected-CCA purchases, and fresh E2E evidence.

| Contract | Address | Explorer |
|---|---|---|
| CCABidVaultFactory | [`0x7D4A76812a8Fd92961224cC9E7d760Ed2fb7994b`](https://sepolia.etherscan.io/address/0x7D4A76812a8Fd92961224cC9E7d760Ed2fb7994b) | [Etherscan](https://sepolia.etherscan.io/address/0x7D4A76812a8Fd92961224cC9E7d760Ed2fb7994b) |
| CCABidRegistry | [`0xa78CB01CE87a1156B26196440222ED32Ef9C09F2`](https://sepolia.etherscan.io/address/0xa78CB01CE87a1156B26196440222ED32Ef9C09F2) | [Etherscan](https://sepolia.etherscan.io/address/0xa78CB01CE87a1156B26196440222ED32Ef9C09F2) |
| BidPod implementation | [`0x142b57eFE380478Da013a7d500Df084d5AFC7abb`](https://sepolia.etherscan.io/address/0x142b57eFE380478Da013a7d500Df084d5AFC7abb) | [Etherscan](https://sepolia.etherscan.io/address/0x142b57eFE380478Da013a7d500Df084d5AFC7abb) |
| DemoToken | [`0x8AECdE94ABa9f786c48CB03B3fb186F41bbF6939`](https://sepolia.etherscan.io/address/0x8AECdE94ABa9f786c48CB03B3fb186F41bbF6939) | [Etherscan](https://sepolia.etherscan.io/address/0x8AECdE94ABa9f786c48CB03B3fb186F41bbF6939) |
| CCA auction | [`0x20E46ca778091c8B9Df49Ce6deeCdAd757fe83ed`](https://sepolia.etherscan.io/address/0x20E46ca778091c8B9Df49Ce6deeCdAd757fe83ed) | [Etherscan](https://sepolia.etherscan.io/address/0x20E46ca778091c8B9Df49Ce6deeCdAd757fe83ed) |

Source code has matching runtime and creation bytecode on Sourcify for the
[factory](https://repo.sourcify.dev/11155111/0x7D4A76812a8Fd92961224cC9E7d760Ed2fb7994b),
[registry](https://repo.sourcify.dev/11155111/0xa78CB01CE87a1156B26196440222ED32Ef9C09F2), and
[BidPod implementation](https://repo.sourcify.dev/11155111/0x142b57eFE380478Da013a7d500Df084d5AFC7abb).

Auction window: start block **12280492**, end block **12280532**, claim block **12280537**.

### E2E proof

- **3 bids:** two claims through the registry and one rival bid directly on the CCA.
- **Mid-auction trade:** `tradeBlock 12280509 < endBlock 12280532`.
- **Distinct counterparties:** buyer and seller are different wallets.
- **Settled claims:** both claims reached `Settled` after `exit` + `finalize`.
- **Payout verified:** buyer and seller each received `35714285714285714285714` demo tokens.

Full machine-readable record with all 19 transaction hashes, block numbers, and Etherscan links: [`deployments/sepolia.json`](deployments/sepolia.json).

<details>
<summary>Key Sepolia transactions</summary>

| Step | Etherscan |
|---|---|
| Deploy factory + registry + pod implementation | [tx](https://sepolia.etherscan.io/tx/0xa2a1ccc6a1be6b202eae32d32fc02014d122050af58918a34d86d3ac10b76d55) |
| Deploy demo token | [tx](https://sepolia.etherscan.io/tx/0xd6310d414979422be952a13c018795c749a3f23165e4d3110f0a2edd1d4345da) |
| Create CCA auction | [tx](https://sepolia.etherscan.io/tx/0x5d82f81825e0fdeba777eaec8d7c950ffeed1c294b69c6abb80f87ee19f2ee0b) |
| Buy claim A mid-auction | [tx](https://sepolia.etherscan.io/tx/0x1a318641d97eee293e8ece7d7cceec68a51102ea423a2b92b3098aff718648b6) |
| Finalize claim A | [tx](https://sepolia.etherscan.io/tx/0x08ce12ba04b9eb9ee4d4456f878292acc72f1068917db99739c98b620d00dbd2) |
| Finalize claim B | [tx](https://sepolia.etherscan.io/tx/0x0f3d06b35276a2625cf9bc5ac3b2ab68f7f6ad27e232bc05ac833dc3881e9891) |

</details>

## Stack

| Layer | Technologies |
|---|---|
| Smart contracts | Solidity 0.8.26, Foundry, canonical Uniswap CCA v2.1.0 |
| Contract tests | 27 Sepolia fork tests + 44 audit regression tests + 5 CCA spike tests |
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

# 27/27 fork tests
export SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cd contracts
forge test --match-path test/HokoraCore.t.sol --fork-url "$SEPOLIA_RPC_URL"

# 5/5 CCA spike tests
forge test --match-path test/HokoraSpike.t.sol --fork-url "$SEPOLIA_RPC_URL"

# 44/44 audit regression tests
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
- ERC-721 `transferFrom` and both `safeTransferFrom` overloads require owner, token approval, or operator approval.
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
  test/             27 fork tests + 44 audit regressions + 5 CCA spike tests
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
