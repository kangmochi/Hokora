# Hokora agents

Deterministic agents — no LLM in the core loop. Every decision is derivable from on-chain state and
events, so any run can be replayed from the recorded tx hashes.

| Agent | What it does | Signal |
|---|---|---|
| `seller.ts` | creates a claim on a live auction, then lists it | `clearingPrice >= bid.maxPrice` (off-chain) |
| `buyer.ts` | buys the first listing within `maxAskPrice` **and** a local budget cap | listing scan, no LLM |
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
npx tsx src/buyer.ts      <registry> <maxAskPriceWei> <budgetWei> [maxTokenId]
npx tsx src/settlement.ts <auction> <registry> <tokenId>
npx tsx src/e2e.ts        <auction> <registry> [out.json]
```

## Design notes

- **No fill math.** `bids().tokensFilled` is 0 until the CCA processes an exit, so the agents never
  use it to decide anything. They read it only for reporting, after exit.
- **Hints are event-derived.** `lastFullyFilledCheckpointBlock` is the last `CheckpointUpdated`
  whose `clearingPriceQ96 < bid.maxPrice`; `outbidBlock` is the first one where it is not.
- **Budget cap replaces the guard.** ParticleCS was dropped (docs/DECISIONS.md D8), so the buyer's
  spend limit is enforced locally before signing. It is not an on-chain guarantee.
- **finalize is self-sufficient.** `BidPod.finalize` checkpoints internally before `claimTokens`,
  so an agent cannot wedge settlement by forgetting a checkpoint.

## Resume an interrupted fixture

Set `RESUME=1` to skip bids/listings/purchases that already landed on-chain. The script recovers bid ids
and the purchase block from events, then continues with `exit` + `finalize`.
