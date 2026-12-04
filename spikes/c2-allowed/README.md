# C2-ALLOWED — Bloxchain guard policy install (partial)

Timeboxed investigation, 45 minutes. Result: **partial** — the instant meta-tx path is proven,
policy installation is not.

## Proven

| Claim | Evidence |
|---|---|
| Anvil Sepolia fork, official BasicFactory/BasicAccount | account `0x45Db…20a8` |
| Owner-signed + broadcaster-submitted meta-tx mines in ONE tx | `guardConfigBatchRequestAndApprove` status=success |
| **No 24h timelock wait for guard config** | install landed in the same transaction (~7s block drift) |
| Unwhitelisted selector rejected on-chain | `ResourceNotFound(bytes32)` |

## Not proven

- `ADD_TARGET_TO_WHITELIST` + `REGISTER_FUNCTION` do **not** apply (whitelist reads `[]`,
  `getFunctionSchema(0x60e4742d)` reverts) even though the meta-tx mines successfully.
- `requestAndApproveExecution` of a runtime selector therefore cannot be demonstrated yet.

## Key findings (written up in ../../FEEDBACK.md)

1. `executionSelector` must be `0x0be9292f` (`executeGuardConfigBatch`) — not the handler's own
   selector — otherwise `HandlerForSelectorMismatch`.
2. The meta-tx nonce MUST come from `getSignerNonce`; the builder defaults to 0 → `InvalidNonce(0,1)`.
3. Successful mining is not evidence that the config actions applied. Always read back
   `getFunctionWhitelistTargets` / `getFunctionSchema`.

## Run

```bash
anvil --fork-url "$SEPOLIA_RPC_URL" --fork-block-number 12266389 --port 8545 \
  --gas-limit 200000000 --enable-tx-gas-limit --disable-code-size-limit --block-time 1
node phaseA.mjs
```
