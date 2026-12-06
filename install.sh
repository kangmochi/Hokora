#!/usr/bin/env bash
# Reproducible dependency install for Hokora.
# Pins the canonical Uniswap CCA at the audited v2.1.0 tag; never forks the protocol.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if ! command -v forge >/dev/null; then
  if [ -x "$HOME/.foundry/bin/forge" ]; then
    export PATH="$HOME/.foundry/bin:$PATH"
  else
    echo "Foundry is required: curl -L https://foundry.paradigm.xyz | bash && foundryup" >&2
    exit 1
  fi
fi

# Upstream CCA dependencies declare some GitHub submodules over SSH.
git config url."https://github.com/".insteadOf "git@github.com:"

cd contracts

# Old checkouts may contain committed gitlinks or dangling local symlinks.
for dep in lib/forge-std lib/cca; do
  if [ -L "$dep" ] || [ -f "$dep" ]; then
    rm -f "$dep"
  elif [ -d "$dep" ]; then
    rm -rf "$dep"
  fi
done

git clone https://github.com/foundry-rs/forge-std.git lib/forge-std
git -C lib/forge-std checkout --detach f3dae6e6ee381f25eb6a246f7da9b85c91a68219

git clone --branch v2.1.0 --depth 1 https://github.com/Uniswap/continuous-clearing-auction.git lib/cca
git -C lib/cca submodule update --init --depth 1 \
  lib/blocknumberish \
  lib/liquidity-launcher \
  lib/openzeppelin-contracts \
  lib/permit2 \
  lib/solady \
  lib/v4-periphery
git -C lib/cca/lib/v4-periphery submodule update --init --depth 1 lib/v4-core

forge build
echo "OK — run: forge test --match-path test/HokoraCore.t.sol --fork-url \$SEPOLIA_RPC_URL"
