# Hokora agents

Deterministic agents — no LLM in the core loop. Every decision is derivable from on-chain state and
events, so any run can be replayed from the recorded tx hashes.

| Agent | What it does | Signal |
|---|---|---|
| `seller.ts` | creates a claim on a live auction, then lists it | `clearingPrice >= bid.maxPrice` (off-chain) |
| `buyer.ts` | buys the first allowlisted, economically valid listing within `maxAskPrice` **and** a local budget cap | listing + pod/CCA policy reads, no LLM |
| `settlement.ts` | `exit()` with hints from `CheckpointUpdated`, then `finalize()` | event-derived block numbers |
| `e2e.ts` | runs the whole fixture and writes `deployments/sepolia.json` | — |

## Setup

```bash
cd agents
cp .env.example .env       # fill PRIVATE_KEY / BUYER_PRIVATE_KEY locally
npm install
```

## Run

```bash
npx tsx src/seller.ts     <auction> <registry> [maxPriceQ96] [amountWei] [askPriceWei]
npx tsx src/buyer.ts      <auction> <registry> [maxAskPriceWei] [budgetWei] [maxTokenId]
npx tsx src/settlement.ts <auction> <registry> <tokenId>
npx tsx src/e2e.ts        <auction> <registry> [out.json]
```

## Design notes

- **No fill math.** `bids().tokensFilled` is 0 until the CCA processes an exit, so the agents never
  use it to decide anything. They read it only for reporting, after exit.
- **Hints are event-derived.** `lastFullyFilledCheckpointBlock` is the last `CheckpointUpdated`
  whose `clearingPriceQ96 < bid.maxPrice`; `outbidBlock` is the first one where it is not.
- **Buyer policy is on-chain anchored.** Before signing, the buyer reads the pod's CCA and bid,
  requires the registry's `allowedAuction(cca)`, checks `bid.owner == pod`, validates the Q96 amount
  and max price, rejects `askPrice > bid amount`, skips self-purchases, and requires an unexited bid
  inside the auction window. It only buys native-ETH registries, requires the pod's CCA to match the
  requested auction, and passes the exact ask plus expected CCA to the 3-arg `buyBidClaim` overload.
- **Budget cap is enforced locally.** The buyer's spend limit is checked before signing and is not
  an on-chain guarantee.
- **finalize is self-sufficient.** `BidPod.finalize` checkpoints internally before `claimTokens`,
  so an agent cannot wedge settlement by forgetting a checkpoint.

## Resume an interrupted fixture

Set `RESUME=1` to skip bids/listings/purchases that already landed on-chain. The script recovers bid ids
and the purchase block from events, then continues with `exit` + `finalize`.

The proof record includes contract addresses, distinct participant wallets, all three bid ids, pod
addresses, claim states, transaction receipts, settlement events, and final demo-token balances.
