#!/usr/bin/env bash
# Reproducible dependency install for Hokora.
# Pins the canonical Uniswap CCA at the audited v2.1.0 tag; never forks the protocol.
set -euo pipefail
cd "$(dirname "$0")/contracts"

if ! command -v forge >/dev/null; then
  echo "Foundry is required: curl -L https://foundry.paradigm.xyz | bash && foundryup" >&2
  exit 1
fi

mkdir -p lib
if [ ! -d lib/forge-std ]; then
  git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std
fi
if [ ! -d lib/cca ]; then
  git clone --depth 1 --branch v2.1.0 https://github.com/Uniswap/continuous-clearing-auction lib/cca
  # upstream declares the openzeppelin submodule over SSH; force HTTPS so a clean clone works
  git -C lib/cca config url."https://github.com/".insteadOf "git@github.com:"
  git -C lib/cca submodule update --init --recursive --depth 1
fi

forge build
echo "OK — run: forge test --match-path test/HokoraCore.t.sol --fork-url \$SEPOLIA_RPC_URL"
