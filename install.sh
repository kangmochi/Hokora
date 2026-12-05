#!/usr/bin/env bash
# Reproducible dependency install for Hokora.
# Pins the canonical Uniswap CCA at the audited v2.1.0 tag; never forks the protocol.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if ! command -v forge >/dev/null; then
  echo "Foundry is required: curl -L https://foundry.paradigm.xyz | bash && foundryup" >&2
  exit 1
fi

# Upstream CCA dependencies declare some GitHub submodules over SSH.
git config url."https://github.com/".insteadOf "git@github.com:"

git submodule update --init contracts/lib/cca contracts/lib/forge-std
git -C contracts/lib/cca submodule update --init \
  lib/blocknumberish \
  lib/liquidity-launcher \
  lib/openzeppelin-contracts \
  lib/permit2 \
  lib/solady \
  lib/v4-periphery
git -C contracts/lib/cca/lib/v4-periphery submodule update --init lib/v4-core

cd contracts
forge build
echo "OK — run: forge test --match-path test/HokoraCore.t.sol --fork-url \$SEPOLIA_RPC_URL"
