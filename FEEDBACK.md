# Feedback

## Uniswap (CCA v2.1.0)

- `bids(id).tokensFilled` is only populated inside `_processExit`, so integrators cannot size a
  bid's fill before exiting. A read-only `pendingTokensFilled(bidId)` view would remove the need
  for an off-chain reimplementation of checkpoint accounting.
- `exitBid` requires `maxPrice > clearingPrice` strictly while `exitPartiallyFilledBid` accepts the
  outbid case; since the clearing price snaps to the top bid's max price, integrators must branch
  on the comparison rather than assume `exitBid` is the common path.
- Hint arguments (`lastFullyFilledCheckpointBlock`, `outbidBlock`) must be reconstructed from
  `CheckpointUpdated`; an event index or helper returning valid hints would remove a footgun.

## Bloxchain (SDK 2.0.2 / contracts 2.0.0)

- `timeLockPeriodSec` rejects everything below 86400 with no documentation of the floor; the
  error fires deep inside `initialize` during a CREATE2 clone, surfacing as `OperationFailed()`.
- The Sepolia catalog's 100M gas overlay is invisible to a local Anvil fork (EIP-7825 caps at
  16.7M by default), so the documented mint path fails locally until the node is reconfigured.
- Guard rejection surfaces as `ResourceNotFound(bytes32)` rather than `NoPermission`; this is
  correct but easy to misread while debugging.
