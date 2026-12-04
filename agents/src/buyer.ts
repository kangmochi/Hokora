// Buyer agent — deterministic. Scans open listings, buys the first one whose ask fits both the
// per-purchase maxAskPrice and a local budget cap. Uniswap-only build: the purchase is signed by a
// plain EOA (ParticleCS was dropped, see docs/DECISIONS.md D8). The budget cap below is the
// replacement for the GuardController spend limit and is enforced BEFORE any transaction is sent.
//
// Usage: node src/buyer.ts <registry> <maxAskPriceWei> <budgetWei> [maxTokenId]
import { wallet, REGISTRY_ABI, publicClient, getClaim, log, eth, formatEther, type Address } from './lib.ts';

const [registryArg, maxAskArg, budgetArg, maxIdArg] = process.argv.slice(2);
if (!registryArg) {
  console.error('usage: node src/buyer.ts <registry> <maxAskPriceWei> <budgetWei> [maxTokenId]');
  process.exit(1);
}

const registry = registryArg as Address;
const maxAskPrice = BigInt(maxAskArg ?? '300000000000000'); // 0.0003 ETH
const budget = BigInt(budgetArg ?? '1000000000000000'); // 0.001 ETH overall
const maxTokenId = BigInt(maxIdArg ?? '20');

const { account, client } = wallet('BUYER_PRIVATE_KEY');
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

  try {
    const hash = await client.writeContract({
      address: registry, abi: REGISTRY_ABI, functionName: 'buyBidClaim',
      args: [tokenId, maxAskPrice], value: claim.askPrice,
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
