# Uniswap CCA v2.1.0 Developer Feedback

Built **Hokora** against canonical, unmodified `Uniswap/continuous-clearing-auction` (`v2.1.0`) on Ethereum Sepolia.

- **`bids(id).tokensFilled` pre-exit visibility:** `tokensFilled` stays `0` until `_processExit` executes. Exposing a read-only `pendingTokensFilled(bidId)` view would save integrators from reconstructing checkpoint fill state off-chain.
- **`exitBid` vs `exitPartiallyFilledBid` routing:** `exitBid` requires `maxPrice > clearingPrice` strictly while `exitPartiallyFilledBid` covers boundary/outbid cases. Documenting this branching clearly (or providing a unified `exitAnyBid` helper) would prevent integration pitfalls.
- **Checkpoint hints ergonomics:** Reconstructing `lastFullyFilledCheckpointBlock` and `outbidBlock` from `CheckpointUpdated` logs works, but an on-chain/lens helper returning valid exit hints for a `bidId` would greatly simplify settlement agents.
- **End-block checkpoint requirement before `claimTokens`:** `claimTokens` reverts unless the end block is explicitly checkpointed first. Making `claimTokens` auto-checkpoint when `block.number >= claimBlock` (or exposing `isEndBlockCheckpointed()`) would prevent wedged settlements.
