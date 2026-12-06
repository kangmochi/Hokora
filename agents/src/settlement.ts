// Settlement agent — deterministic. Derives the exit hints from `CheckpointUpdated`, calls
// `registry.exit(...)`, then `registry.finalize(...)` once the claim block is reached.
// It never guesses: every block number comes from events or from the CCA's own getters.
//
// Usage: node src/settlement.ts <auction> <registry> <tokenId>
import {
  wallet,
  REGISTRY_ABI,
  CCA_ABI,
  publicClient,
  settlementHints,
  getClaim,
  log,
  eth,
  type Address,
} from './lib.ts';

const [auctionArg, registryArg, tokenIdArg] = process.argv.slice(2);
if (!auctionArg || !registryArg || !tokenIdArg) {
  console.error('usage: node src/settlement.ts <auction> <registry> <tokenId>');
  process.exit(1);
}

const auction = auctionArg as Address;
const registry = registryArg as Address;
const tokenId = BigInt(tokenIdArg);

const { account, client } = wallet();
log('settlement', `account ${account.address}`, { tokenId: tokenId.toString() });

const claim = await getClaim(registry, tokenId);
const bidId = await publicClient.readContract({
  address: claim.pod as Address,
  abi: [{ type: 'function', name: 'bidId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const,
  functionName: 'bidId',
});

const [endBlock, claimBlock, graduated] = await Promise.all([
  publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'endBlock' }),
  publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'claimBlock' }),
  publicClient.readContract({ address: auction, abi: CCA_ABI, functionName: 'isGraduated' }),
]);

log('settlement', 'window', {
  endBlock: endBlock.toString(),
  claimBlock: claimBlock.toString(),
  graduated,
});

// ------------------------------------------------------------------ phase 1: exit
if (claim.state === 1) {
  const { lastFullyFilled, outbidBlock } = await settlementHints(auction, bidId);
  log('settlement', 'hints from CheckpointUpdated', {
    lastFullyFilled: lastFullyFilled.toString(),
    outbidBlock: outbidBlock.toString(),
  });

  let hash;
  try {
    hash = await client.writeContract({
      address: registry,
      abi: REGISTRY_ABI,
      functionName: 'exit',
      args: [tokenId, BigInt(lastFullyFilled), BigInt(outbidBlock)],
      gas: 3_000_000n,
    });
  } catch (e) {
    // CCA rejects stale hints; the bid's own start block is always a valid fully-filled anchor
    log('settlement', 'exit failed, retrying with startBlock hint', { reason: (e as { shortMessage?: string }).shortMessage });
    const bid = await settlementHints(auction, bidId);
    hash = await client.writeContract({
      address: registry,
      abi: REGISTRY_ABI,
      functionName: 'exit',
      args: [tokenId, BigInt(bid.bid.startBlock), BigInt(outbidBlock)],
      gas: 3_000_000n,
    });
  }
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  log('settlement', `exit tx ${hash}`, { status: rc.status });
  if (rc.status !== 'success') process.exit(1);
} else {
  log('settlement', `claim already past Active (state ${claim.state})`);
}

// ------------------------------------------------------------------ phase 2: finalize
// Graduation can change during/after exit; re-read it before choosing the settlement window.
const graduatedAfterExit = await publicClient.readContract({
  address: auction, abi: CCA_ABI, functionName: 'isGraduated',
});
log('settlement', 'post-exit window', { graduated: graduatedAfterExit });
const openAt = graduatedAfterExit ? claimBlock : endBlock;
let block = await publicClient.getBlockNumber();
while (block < openAt) {
  const wait = Number(openAt - block) * 12_000;
  log('settlement', `waiting for block ${openAt}`, { current: block.toString(), sleepMs: Math.min(wait, 60_000) });
  await new Promise((r) => setTimeout(r, Math.min(wait, 60_000)));
  block = await publicClient.getBlockNumber();
}

// BidPod.finalize checkpoints internally before claiming, so no manual checkpoint is required.
const before = await publicClient.getBalance({ address: account.address });
const hash = await client.writeContract({
  address: registry, abi: REGISTRY_ABI, functionName: 'finalize', args: [tokenId],
});
const rc = await publicClient.waitForTransactionReceipt({ hash });
log('settlement', `finalize tx ${hash}`, { status: rc.status });

const after = await publicClient.getBalance({ address: account.address });
log('settlement', 'done', { gasSpent: eth(before - after) });
void CCA_ABI;
