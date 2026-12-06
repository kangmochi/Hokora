// Buyer agent — deterministic. Scans open listings, buys the first one whose ask fits both the
// per-purchase maxAskPrice and a local budget cap. The purchase is signed by a plain EOA, and the
// budget cap is enforced BEFORE any transaction is sent.
//
// Usage: node src/buyer.ts <auction> <registry> [maxAskPriceWei] [budgetWei] [maxTokenId]
import { zeroAddress } from 'viem';
import {
  wallet, REGISTRY_ABI, POD_ABI, CCA_ABI, publicClient, getClaim, getBid,
  log, eth, formatEther, type Address,
} from './lib.ts';
import { validateClaimBid } from './buyerPolicy.ts';

const [auctionArg, registryArg, maxAskArg, budgetArg, maxIdArg] = process.argv.slice(2);
if (!auctionArg || !registryArg) {
  console.error('usage: node src/buyer.ts <auction> <registry> [maxAskPriceWei] [budgetWei] [maxTokenId]');
  process.exit(1);
}

const auction = auctionArg as Address;
const registry = registryArg as Address;
const maxAskPrice = BigInt(maxAskArg ?? '300000000000000'); // 0.0003 ETH
const budget = BigInt(budgetArg ?? '1000000000000000'); // 0.001 ETH overall
const maxTokenId = BigInt(maxIdArg ?? '20');

const { account, client } = wallet('BUYER_PRIVATE_KEY');
const currency = await publicClient.readContract({
  address: registry, abi: REGISTRY_ABI, functionName: 'CURRENCY',
});
if (currency !== zeroAddress) throw new Error('buyer agent supports native ETH registries only');
log('buyer', `account ${account.address}`, { maxAsk: eth(maxAskPrice), budget: eth(budget) });

let spent = 0n;

for (let tokenId = 1n; tokenId <= maxTokenId; tokenId++) {
  let claim;
  try {
    claim = await getClaim(registry, tokenId);
  } catch {
    continue; // not minted
  }

  if (!claim.listed || claim.state !== 1) continue;
  if (claim.seller.toLowerCase() === account.address.toLowerCase()) {
    log('buyer', `skip token ${tokenId}: self-purchase`);
    continue;
  }
  log('buyer', `listing found`, { tokenId: tokenId.toString(), ask: formatEther(claim.askPrice) });

  // policy checks, in the order the contract enforces them, but locally and before signing
  if (claim.askPrice > maxAskPrice) {
    log('buyer', `skip token ${tokenId}: ask above maxAskPrice`);
    continue;
  }
  if (spent + claim.askPrice > budget) {
    log('buyer', `skip token ${tokenId}: would exceed budget`, { spent: formatEther(spent), budget: formatEther(budget) });
    continue;
  }

  const balance = await publicClient.getBalance({ address: account.address });
  if (balance <= claim.askPrice) {
    log('buyer', `skip token ${tokenId}: insufficient balance`, { balance: formatEther(balance) });
    continue;
  }

  let rejection: string | null;
  try {
    const [bidId, cca, podExited] = await Promise.all([
      publicClient.readContract({ address: claim.pod, abi: POD_ABI, functionName: 'bidId' }),
      publicClient.readContract({ address: claim.pod, abi: POD_ABI, functionName: 'cca' }),
      publicClient.readContract({ address: claim.pod, abi: POD_ABI, functionName: 'exited' }),
    ]);
    if (cca.toLowerCase() !== auction.toLowerCase()) {
      log('buyer', `skip token ${tokenId}: pod CCA does not match requested auction`);
      continue;
    }
    const [bid, startBlock, endBlock, allowed, currentBlock] = await Promise.all([
      getBid(cca, bidId),
      publicClient.readContract({ address: cca, abi: CCA_ABI, functionName: 'startBlock' }),
      publicClient.readContract({ address: cca, abi: CCA_ABI, functionName: 'endBlock' }),
      publicClient.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'allowedAuction', args: [cca] }),
      publicClient.getBlockNumber(),
    ]);
    rejection = validateClaimBid({
      pod: claim.pod, cca, allowed, askPrice: claim.askPrice, bid, podExited, startBlock, endBlock, currentBlock,
    });
  } catch (e) {
    const msg = (e as { shortMessage?: string }).shortMessage ?? String(e);
    log('buyer', `skip token ${tokenId}: unreadable bid policy data`, { reason: msg });
    continue;
  }

  if (rejection) {
    log('buyer', `skip token ${tokenId}: ${rejection}`);
    continue;
  }

  try {
    const hash = await client.writeContract({
      address: registry, abi: REGISTRY_ABI, functionName: 'buyBidClaim',
      args: [tokenId, claim.askPrice, auction], value: claim.askPrice,
    });
    const rc = await publicClient.waitForTransactionReceipt({ hash });
    log('buyer', `purchased claim ${tokenId} for ${eth(claim.askPrice)}`, { tx: hash, status: rc.status });
    if (rc.status === 'success') {
      spent += claim.askPrice;
      break; // one purchase per run keeps the E2E fixture deterministic
    }
  } catch (e) {
    // an on-chain rejection is a normal outcome (stale listing, outbid exit, etc.)
    const msg = (e as { shortMessage?: string }).shortMessage ?? String(e);
    log('buyer', `purchase rejected for ${tokenId}: ${msg}`);
  }
}

log('buyer', 'done', { spent: formatEther(spent) });
