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

## Bloxchain — GuardController policy install (unresolved, timeboxed at 45 min)

Blocking issue for the governed-buyer demo. Kernel evidence is on an Anvil Sepolia fork with
`@bloxchain/sdk@2.0.2` / `@bloxchain/contracts@2.0.0`.

### What works

- `BasicFactory.cloneBloxDeterministic` mints a `BasicAccount` on a Sepolia fork.
- An OWNER-signed meta-tx submitted by the BROADCASTER through
  `guardConfigBatchRequestAndApprove` **is accepted and mined successfully in one transaction**
  (no 24h queue). This confirms the "instant request-and-approve" path exists; the 86400s
  `timeLockPeriodSec` does **not** gate guard config.

### What does not work

`guardConfigBatchRequestAndApprove` reverts, or mines while applying **none** of its actions:

1. **`HandlerForSelectorMismatch(0xc0baa221)`** when `executionSelector` is set to the handler's
   own selector (the natural reading of `createTxParams`). `EngineBlox._validateExecutionAndHandlerPermissions`
   requires `executionSelector ∈ functions[handlerSelector].handlerForSelectors`, and the shipped
   schema for `guardConfigBatchRequestAndApprove` (`0xc696bdee`) lists only `executeGuardConfigBatch`
   (`0x0be9292f`). Workaround that passes validation: set `executionSelector = 0x0be9292f`.
2. **`InvalidNonce(0, 1)`** because `MetaTransactionBuilder.createMetaTxParams` defaults the nonce
   to 0. The nonce must be read from `getSignerNonce(signer)` first.
3. After both workarounds the tx **mines successfully** but
   `getFunctionWhitelistTargets(0x60e4742d)` returns `[]` and `getFunctionSchema(0x60e4742d)`
   reverts — i.e. `ADD_TARGET_TO_WHITELIST` and `REGISTER_FUNCTION` silently did not apply, while
   `getPendingTransactions()` is empty and no error surfaces to the caller.

### Ask

- A worked example of `guardConfigBatch` that registers a *new* function selector and whitelists
  its target, including the required role grants (`CONTROLLER_CONFIG_BATCH` action permissions)
  and the correct `executionSelector` for the meta-tx.
- Whether a runtime-registered selector must self-reference in its own schema
  (`handlerForSelectors: [self]`) for `requestAndApproveExecution` to accept it afterwards.

Until this is resolved, Hokora runs **Uniswap-only**: the `GuardController` allow/reject demo is
not part of the working path.

## C2 ALLOWED — 60-minute timebox outcome (PARKED, ParticleCS dropped)

### What was fixed during the timebox

1. **`operationType` must be `CONTROLLER_CONFIG_BATCH`** (`0x2b9e8869…`). Passing all-zeros makes
   `EngineBlox.executeTransaction` call the target with a bogus operation and record
   `TxStatus.FAILED` while the outer transaction still succeeds — a silent no-op.
2. **`executionSelector` for a config batch must be `executeGuardConfigBatch` (`0x0be9292f`)**, not
   the entrypoint's own selector (`0xc696bdee`), or
   `HandlerForSelectorMismatch(executionSelector, handlerSelector)`.
3. **Meta-tx nonce must come from `getSignerNonce(signer)`**; the builder defaults to 0 →
   `InvalidNonce(0, 1)`.
4. **Guard config must be executed through the meta-tx entrypoint**, because
   `requestAndApproveExecution` rejects `target == address(this)` with
   `InternalFunctionNotAccessible(bytes4)` — self-targeting is only allowed for system macros.
5. **RBAC grants need `roleConfigBatchRequestAndApprove`**, a separate entrypoint not present in the
   `GuardController` ABI (it lives in the `RuntimeRBAC` ABI). Using the generic meta entrypoint
   returns `FunctionNotFound`.

With 1-5 applied, the guard config meta-tx **applies**: `getFunctionWhitelistTargets(0x60e4742d)`
returns the whitelisted target, and a non-whitelisted selector still reverts
`ResourceNotFound(bytes32)`.

### What still blocks ALLOWED

`requestAndApproveExecution` of the whitelisted selector reverts `NoPermission(broadcaster)`.
`getActiveRolePermissions(BROADCASTER_ROLE)` shows grants for the guard/RBAC selectors but **not**
for the runtime-registered target selector, even though the `roleConfigBatchRequestAndApprove`
transaction mined successfully. As with the guard batch before fix #1, a successful transaction is
not evidence the batch applied — the RBAC batch is apparently also failing internally
(`TxExecutionResult` carries empty revert data).

### Ask

- A worked example of granting a **runtime-registered** selector to `BROADCASTER_ROLE` so
  `requestAndApproveExecution` succeeds: which `actionType`/`data` layout, which
  `operationType`, and whether the *metadata* action bit must also be set alongside bit 6.
- Whether a freshly registered selector requires a separate `REGISTER_FUNCTION` on the RBAC side.

**Decision:** ParticleCS is dropped from the working path (blueprint §8 kill condition). Hokora
ships Uniswap-only; the buyer agent uses a plain EOA. Revisit only if the above is answered before
submission and time remains.
