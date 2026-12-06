// E2E fixture orchestrator — runs the whole Hokora loop on a live network and records every tx.
// Deterministic: same inputs, same call order, no LLM.
//
// Fixture: 1 auction, 3 bids, 2 listings, 1 purchase, 1 exit + finalize.
// Usage: node src/e2e.ts <auction> <registry> [outFile]
import fs from 'node:fs';
import path from 'node:path';
import { decodeEventLog, toEventSelector } from 'viem';
import {
  wallet,
  REGISTRY_ABI,
  CCA_ABI,
  POD_ABI,
  ERC20_ABI,
  publicClient,
  getClaim,
  getBid,
  isOutbid,
  settlementHints,
  log,
  eth,
  type Address,
} from './lib.ts';

const [auctionArg, registryArg, outArg] = process.argv.slice(2);
if (!auctionArg || !registryArg) {
  console.error('usage: node src/e2e.ts <auction> <registry> [out.json]');
  process.exit(1);
}

const auction = auctionArg as Address;
const registry = registryArg as Address;
const outFile = outArg ?? 'deployments/sepolia.json';
const resume = process.env.RESUME === '1';

const { account, client } = wallet();
const txs: Record<string, string> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SUBMIT_BID_ABI = [{ type: 'function', name: 'submitBid', stateMutability: 'payable',
  inputs: [{ name: 'maxPriceQ96', type: 'uint256' }, { name: 'amount', type: 'uint128' },
           { name: 'owner', type: 'address' }, { name: 'hookData', type: 'bytes' }],
  outputs: [{ type: 'uint256' }] }] as const;

async function send(label: string, fn: () => Promise<`0x${string}`>) {
  const hash = await fn();
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  txs[label] = hash;
  log('e2e', `${label}`, { tx: hash, status: rc.status });
  if (rc.status !== 'success') throw new Error(`${label} reverted`);
  return hash;
}

const start = await publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'startBlock' });
const end = await publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'endBlock' });
const claimBlock = await publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'claimBlock' });
log('e2e', 'auction window', { start: start.toString(), end: end.toString(), claimBlock: claimBlock.toString() });

// ---------------------------------------------------------------- wait for the auction to open
// Sepolia broadcasts land a few blocks later, so bidding before startBlock reverts.
let block = await publicClient.getBlockNumber();
while (block < start) {
  const ms = Number(start - block) * 12_000;
  log('e2e', 'waiting for startBlock', { current: block.toString(), start: start.toString(), sleepMs: Math.min(ms, 60_000) });
  await sleep(Math.min(Math.max(ms, 3_000), 60_000));
  block = await publicClient.getBlockNumber();
}

// ---------------------------------------------------------------- 3 bids (2 via claims, 1 rival)
// Bid A: claim, low price -> will be outbid
if (!resume || (await getClaim(registry, 1n)).state === 0) {
  await send('bidA_createClaim', () =>
    client.writeContract({
      address: registry, abi: REGISTRY_ABI, functionName: 'createPodAndBid',
      args: [auction, 1_000_000_000_000_000n, 1_000_000_000_000_000n, '0x'], value: 1_000_000_000_000_000n,
      gas: 5_000_000n,
    }));
} else {
  log('e2e', 'resume: claim A already exists');
}

// Bid B: claim, higher price -> should survive above the clearing price
if (!resume || (await getClaim(registry, 2n)).state === 0) {
  await send('bidB_createClaim', () =>
    client.writeContract({
      address: registry, abi: REGISTRY_ABI, functionName: 'createPodAndBid',
      args: [auction, 3_000_000_000_000_000n, 1_000_000_000_000_000n, '0x'], value: 1_000_000_000_000_000n,
      gas: 5_000_000n,
    }));
} else {
  log('e2e', 'resume: claim B already exists');
}

// Bid C: rival bid straight on the CCA (no claim), from its OWN wallet when provided.
// The rival is what pushes the clearing price up so bids A/B go outbid — the listing trigger.
const rivalPk = process.env.RIVAL_PRIVATE_KEY;
const rival = rivalPk ? wallet('RIVAL_PRIVATE_KEY') : null;
let rivalAddress = rival?.account.address ?? account.address;
if (rival) {
  if (rivalAddress === account.address) throw new Error('RIVAL_PRIVATE_KEY equals PRIVATE_KEY');
  log('e2e', 'rival wallet', { address: rivalAddress });
}
if (resume) {
  log('e2e', 'resume: bid C already submitted');
} else if (rivalPk) {
  await send('bidC_submitBid', () =>
    rival!.client.writeContract({
      address: auction, abi: SUBMIT_BID_ABI,
      functionName: 'submitBid',
      args: [5_000_000_000_000_000n, 2_000_000_000_000_000n, rivalAddress, '0x'],
      value: 2_000_000_000_000_000n,
      gas: 5_000_000n,
    }));
} else {
  log('e2e', 'RIVAL_PRIVATE_KEY missing — Bid C falls back to the seller wallet');
  await send('bidC_submitBid', () =>
    client.writeContract({
      address: auction, abi: SUBMIT_BID_ABI,
      functionName: 'submitBid',
      args: [5_000_000_000_000_000n, 2_000_000_000_000_000n, rivalAddress, '0x'],
      value: 2_000_000_000_000_000n,
      gas: 5_000_000n,
    }));
}

await sleep(1000);

// Resolve bid ids from the PodAndBidCreated events emitted by the two createPodAndBid calls.
// Reading podOf() immediately after broadcast can hit a not-yet-visible state, and the event is the
// authoritative record anyway.
const created = await publicClient.getLogs({
  address: registry,
  fromBlock: start > 100n ? start - 100n : 0n,
  toBlock: await publicClient.getBlockNumber(),
});
const podEvent = REGISTRY_ABI.find((x) => x.type === 'event' && x.name === 'PodAndBidCreated')!;
const podTopic = toEventSelector(podEvent);
const bidByToken = new Map<string, bigint>();
for (const l of created) {
  if (l.topics[0] !== podTopic) continue;
  const { args } = decodeEventLog({ abi: REGISTRY_ABI, data: l.data, topics: l.topics });
  const createdArgs = args as { tokenId: bigint; bidId: bigint };
  bidByToken.set(createdArgs.tokenId.toString(), createdArgs.bidId);
}
const bidA = bidByToken.get('1');
const bidB = bidByToken.get('2');
if (bidA === undefined || bidB === undefined) {
  throw new Error(`could not resolve bid ids from PodAndBidCreated (found ${bidByToken.size})`);
}
log('e2e', 'bids', { A: bidA.toString(), B: bidB.toString() });
void POD_ABI;

// ---------------------------------------------------------------- trade WHILE the auction runs
// This is the product thesis: a claim on a still-locked CCA bid changes hands before settlement.
block = await publicClient.getBlockNumber();
if (block >= end) {
  log('e2e', 'WARNING auction already ended — mid-auction trading cannot be demonstrated');
} else {
  log('e2e', 'mid-auction trading window', { current: block.toString(), end: end.toString() });
}

const askA = 400_000_000_000_000n;
const askB = 800_000_000_000_000n;
const claimABeforeList = await getClaim(registry, 1n);
const claimBBeforeList = await getClaim(registry, 2n);
const ownerABeforeList = await publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'ownerOf', args: [1n] });
if ((!resume || !claimABeforeList.listed) && ownerABeforeList === account.address) {
  await send('listA_midAuction', () => client.writeContract({ address: registry, abi: REGISTRY_ABI, functionName: 'list', args: [1n, askA] }));
}
if ((!resume || !claimBBeforeList.listed) && await publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'ownerOf', args: [2n] }) === account.address) {
  await send('listB_midAuction', () => client.writeContract({ address: registry, abi: REGISTRY_ABI, functionName: 'list', args: [2n, askB] }));
}

const buyerPk = process.env.BUYER_PRIVATE_KEY;
let buyerAddress: Address | null = null;
if (!buyerPk) {
  log('e2e', 'BUYER_PRIVATE_KEY missing — skipping the purchase step');
} else {
  const buyer = wallet('BUYER_PRIVATE_KEY');
  buyerAddress = buyer.account.address;
  const currentOwner = await publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'ownerOf', args: [1n] });
  if (!resume || currentOwner === account.address) {
    await send('buyClaimA_midAuction', () =>
      buyer.client.writeContract({
        address: registry, abi: REGISTRY_ABI, functionName: 'buyBidClaim', args: [1n, askA, auction], value: askA,
      }));
  } else {
    log('e2e', 'resume: claim A already purchased');
  }
  const newOwner = await publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'ownerOf', args: [1n] });
  log('e2e', 'claim 1 traded mid-auction', { newOwner, seller: account.address, sameWallet: newOwner === account.address });
}

// Prove the auction had NOT ended when the trade happened. On resume, recover the block from the
// ClaimPurchased event instead of using the current block.
let tradeBlock = await publicClient.getBlockNumber();
if (txs.buyClaimA_midAuction) {
  tradeBlock = (await publicClient.getTransactionReceipt({ hash: txs.buyClaimA_midAuction as `0x${string}` })).blockNumber;
} else {
  const purchaseEvent = REGISTRY_ABI.find((x) => x.type === 'event' && x.name === 'ClaimPurchased')!;
  const purchaseTopic = toEventSelector(purchaseEvent);
  const purchaseLogs = await publicClient.getLogs({
    address: registry, fromBlock: start > 100n ? start - 100n : 0n, toBlock: 'latest',
  });
  for (const l of purchaseLogs) {
    if (l.topics[0] !== purchaseTopic) continue;
    const { args } = decodeEventLog({ abi: REGISTRY_ABI, data: l.data, topics: l.topics });
    if ((args as { tokenId: bigint }).tokenId === 1n) {
      tradeBlock = l.blockNumber;
      break;
    }
  }
}
log('e2e', 'trade block vs endBlock', { tradeBlock: tradeBlock.toString(), end: end.toString(), midAuction: tradeBlock < end });

// ---------------------------------------------------------------- wait for the auction to end
while (block <= end) {
  const remaining = Number(end - block) * 12_000;
  log('e2e', 'waiting for endBlock', { current: block.toString(), end: end.toString(), sleepMs: Math.min(remaining, 60_000) });
  await sleep(Math.min(Math.max(remaining, 5_000), 60_000));
  block = await publicClient.getBlockNumber();
}

// end-block checkpoint (the settlement agent would do this; the E2E does it explicitly so the
// outbid signal below is readable on-chain)
await send('checkpoint_end', () =>
  client.writeContract({ address: auction, abi: CCA_ABI, functionName: 'checkpoint' }));

const aOut = await isOutbid(auction, bidA);
const bOut = await isOutbid(auction, bidB);
log('e2e', 'outbid signal', { A: aOut.outbid, B: bOut.outbid, clearingPrice: aOut.clearingPrice.toString() });

// ---------------------------------------------------------------- exit + finalize both claims
for (const [label, tokenId, bidId] of [['A', 1n, bidA], ['B', 2n, bidB]] as const) {
  const claim = await getClaim(registry, tokenId);
  if (claim.state !== 1) {
    log('e2e', `claim ${label} not Active, skipping exit`);
    continue;
  }
  const { lastFullyFilled, outbidBlock } = await settlementHints(auction, bidId as bigint);
  log('e2e', `hints claim ${label}`, { lastFullyFilled: lastFullyFilled.toString(), outbidBlock: outbidBlock.toString() });
  try {
    await send(`exit${label}`, () =>
      client.writeContract({
        address: registry, abi: REGISTRY_ABI, functionName: 'exit',
        args: [tokenId, BigInt(lastFullyFilled), BigInt(outbidBlock)],
        gas: 3_000_000n,
      }));
  } catch (e) {
    // CCA hint validation is strict; the bid's start block is always a valid anchor
    log('e2e', `exit${label} rejected, retrying with startBlock hint`, { reason: (e as { shortMessage?: string }).shortMessage });
    const bid = await getBid(auction, bidId as bigint);
    await send(`exit${label}_retry`, () =>
      client.writeContract({
        address: registry, abi: REGISTRY_ABI, functionName: 'exit',
        args: [tokenId, BigInt(bid.startBlock), BigInt(outbidBlock)],
        gas: 3_000_000n,
      }));
  }
}

block = await publicClient.getBlockNumber();
while (block < claimBlock) {
  const remaining = Number(claimBlock - block) * 12_000;
  log('e2e', 'waiting for claimBlock', { current: block.toString(), claimBlock: claimBlock.toString() });
  await sleep(Math.min(Math.max(remaining, 5_000), 60_000));
  block = await publicClient.getBlockNumber();
}

for (const [label, tokenId] of [['A', 1n], ['B', 2n]] as const) {
  const claim = await getClaim(registry, tokenId);
  if (claim.state === 2) {
    await send(`finalize${label}`, () =>
      client.writeContract({ address: registry, abi: REGISTRY_ABI, functionName: 'finalize', args: [tokenId] }));
  } else {
    log('e2e', `claim ${label} state ${claim.state}, not finalizing`);
  }
}

// ---------------------------------------------------------------- record
const [factory, podImplementation, demoToken] = await Promise.all([
  publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'OWNER' }),
  publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'POD_IMPL' }),
  publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'token' }),
]);
const [claimA, claimB] = await Promise.all([getClaim(registry, 1n), getClaim(registry, 2n)]);
const stateNames = ['None', 'Active', 'ExitedAwaitingClaim', 'Settled', 'Refunded'] as const;
const buyerTokenBalance = buyerAddress
  ? await publicClient.readContract({ address: demoToken, abi: ERC20_ABI, functionName: 'balanceOf', args: [buyerAddress] })
  : 0n;
const sellerTokenBalance = await publicClient.readContract({
  address: demoToken, abi: ERC20_ABI, functionName: 'balanceOf', args: [account.address],
});

const bidSubmittedEvent = CCA_ABI.find((x) => x.type === 'event' && x.name === 'BidSubmitted')!;
const bidSubmittedTopic = toEventSelector(bidSubmittedEvent);
const bidEvents = (await publicClient.getLogs({ address: auction, fromBlock: start, toBlock: 'latest' }))
  .filter((l) => l.topics[0] === bidSubmittedTopic)
  .map((l) => decodeEventLog({ abi: CCA_ABI, data: l.data, topics: l.topics }).args as {
    id: bigint; owner: Address; priceQ96: bigint; amount: bigint;
  });
const rivalBid = bidEvents.find((e) => e.owner.toLowerCase() === rivalAddress.toLowerCase());

const settledEvent = REGISTRY_ABI.find((x) => x.type === 'event' && x.name === 'ClaimSettled')!;
const settledTopic = toEventSelector(settledEvent);
const settlementEvents = (await publicClient.getLogs({ address: registry, fromBlock: start, toBlock: 'latest' }))
  .filter((l) => l.topics[0] === settledTopic)
  .map((l) => decodeEventLog({ abi: REGISTRY_ABI, data: l.data, topics: l.topics }).args as {
    tokenId: bigint; holder: Address; tokensOut: bigint; currencyOut: bigint;
  });

const transactions: Record<string, { hash: string; blockNumber: number; status: string; link: string }> = {};
for (const [label, hash] of Object.entries(txs)) {
  const receipt = await publicClient.getTransactionReceipt({ hash: hash as `0x${string}` });
  transactions[label] = {
    hash,
    blockNumber: Number(receipt.blockNumber),
    status: receipt.status,
    link: `https://sepolia.etherscan.io/tx/${hash}`,
  };
}

const record = {
  network: 'sepolia',
  chainId: 11155111,
  contracts: { factory, registry, podImplementation, demoToken, auction },
  participants: {
    deployer: account.address,
    seller: account.address,
    buyer: buyerAddress,
    rival: rivalAddress,
  },
  auctionWindow: { startBlock: Number(start), endBlock: Number(end), claimBlock: Number(claimBlock) },
  bids: { A: Number(bidA), B: Number(bidB), C: rivalBid ? Number(rivalBid.id) : null },
  asks: { A: eth(askA), B: eth(askB) },
  tradeProof: {
    tradeBlock: Number(tradeBlock),
    endBlock: Number(end),
    midAuction: tradeBlock < end,
    buyer: buyerAddress,
    seller: account.address,
    sameWallet: buyerAddress ? buyerAddress.toLowerCase() === account.address.toLowerCase() : null,
  },
  claims: {
    A: { pod: claimA.pod, state: claimA.state, stateName: stateNames[claimA.state] },
    B: { pod: claimB.pod, state: claimB.state, stateName: stateNames[claimB.state] },
  },
  settlementProof: {
    buyerDemoTokenBalance: buyerTokenBalance.toString(),
    sellerDemoTokenBalance: sellerTokenBalance.toString(),
    events: settlementEvents.map((e) => ({
      tokenId: Number(e.tokenId),
      holder: e.holder,
      tokensOut: e.tokensOut.toString(),
      currencyOut: e.currencyOut.toString(),
      currencyOutEth: eth(e.currencyOut),
    })),
  },
  transactions,
  txExplorer: Object.fromEntries(Object.entries(transactions).map(([k, v]) => [k, v.link])),
  at: new Date().toISOString(),
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(record, null, 2));
log('e2e', `wrote ${outFile}`, { txCount: Object.keys(txs).length });
void getBid;
