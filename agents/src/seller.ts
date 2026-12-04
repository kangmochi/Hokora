// Seller agent — deterministic. Creates claims on a live CCA auction and lists them once the bid
// is outbid (clearingPrice >= bid.maxPrice), which is the off-chain signal the product relies on.
//
// Usage: node src/seller.ts <auction> <registry> <maxPriceQ96> <amountWei> <askPriceWei>
import { wallet, REGISTRY_ABI, CCA_ABI, publicClient, isOutbid, getClaim, log, eth, type Address, type Hex } from './lib.ts';

const [auctionArg, registryArg, maxPriceArg, amountArg, askArg] = process.argv.slice(2);

if (!auctionArg || !registryArg) {
  console.error('usage: node src/seller.ts <auction> <registry> [maxPriceQ96] [amountWei] [askPriceWei]');
  process.exit(1);
}

const auction = auctionArg as Address;
const registry = registryArg as Address;
const maxPriceQ96 = BigInt(maxPriceArg ?? '1000000000000000'); // 1e15
const amount = BigInt(amountArg ?? '1000000000000000'); // 0.001 ETH
const askPrice = BigInt(askArg ?? '200000000000000'); // 0.0002 ETH

const { account, client } = wallet();
log('seller', `account ${account.address}`);

// 1. create the claim (pod submits the bid as CCA owner)
const { request, result } = await publicClient.simulateContract({
  address: registry,
  abi: REGISTRY_ABI,
  functionName: 'createPodAndBid',
  args: [auction, maxPriceQ96, amount, '0x'],
  value: amount,
  account: account.address,
});
const hash = await client.writeContract(request);
const rc = await publicClient.waitForTransactionReceipt({ hash });
void result;

const created = rc.logs.find((l) => l.topics[0] && l.address.toLowerCase() === registry.toLowerCase());
log('seller', `created claim tx ${hash}`, { status: rc.status, logCount: created ? rc.logs.length : 0 });

const tokenId = await publicClient.readContract({
  address: registry, abi: REGISTRY_ABI, functionName: 'podOf', args: [1n],
}).then(() => 1n);
const claim = await getClaim(registry, tokenId);
const bidId = await publicClient.readContract({ address: claim.pod as Address, abi: [{ type: 'function', name: 'bidId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const, functionName: 'bidId' });
log('seller', `claim ${tokenId} pod ${claim.pod} bid ${bidId}`, { askEth: eth(askPrice) });

// 2. wait for the outbid signal, then list
const deadline = Date.now() + 30 * 60_000;
let listed = false;
while (Date.now() < deadline && !listed) {
  const { outbid, maxPrice, clearingPrice } = await isOutbid(auction, bidId as bigint);
  log('seller', 'watch', { outbid, clearingPrice: clearingPrice.toString(), maxPrice: maxPrice.toString() });
  if (outbid) {
    const h = await client.writeContract({
      address: registry, abi: REGISTRY_ABI, functionName: 'list', args: [tokenId, askPrice],
    });
    const r = await publicClient.waitForTransactionReceipt({ hash: h });
    log('seller', `listed claim ${tokenId} at ${eth(askPrice)}`, { tx: h, status: r.status });
    listed = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 15_000));
}

log('seller', listed ? 'done' : 'deadline reached without an outbid signal');
void CCA_ABI;
void ({} as unknown as Hex);
