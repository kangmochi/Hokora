# Security Policy

## Supported versions

The `main` branch receives security fixes. The Sepolia deployment linked in the README is the
original pre-audit hackathon demo and is not the current hardened implementation.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting for this repository. Do not open a public issue for
an undisclosed vulnerability, and never include private keys or user funds in a report.

## Scope

Security reports are most relevant to:

- `CCABidRegistry`, `BidPod`, `CCABidVaultFactory`, and `ERC721Minimal`;
- CCA allowlisting, settlement ordering, and ERC-20/ERC-721 transfer handling;
- buyer-agent policy checks and transaction construction.

Dependency updates and test-only changes are welcome through normal pull requests.
