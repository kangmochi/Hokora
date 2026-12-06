// Shared helpers for the Hokora agents. Everything here is deterministic: no LLM, no heuristics
// that cannot be re-derived from on-chain state and events.
import 'dotenv/config';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  formatEther,
  decodeEventLog,
  toEventSelector,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

export const RPC = process.env.SEPOLIA_RPC_URL ?? 'https://ethereum-sepolia-rpc.publicnode.com';

export const chain = { ...sepolia, rpcUrls: { default: { http: [RPC] } } };
export const publicClient = createPublicClient({ chain, transport: http(RPC) });

export function wallet(envName = 'PRIVATE_KEY') {
  const pk = process.env[envName];
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new Error(`${envName} missing or malformed. Copy contracts/.env.example and fill it in locally.`);
  }
  const account = privateKeyToAccount(pk as Hex);
  return { account, client: createWalletClient({ account, chain, transport: http(RPC) }) };
}

// ------------------------------------------------------------------ ABIs (hand-written, minimal)

export const REGISTRY_ABI = [
  { type: 'function', name: 'createPodAndBid', stateMutability: 'payable', inputs: [
    { name: 'cca', type: 'address' }, { name: 'maxPriceQ96', type: 'uint256' },
    { name: 'amount', type: 'uint128' }, { name: 'hookData', type: 'bytes' }], outputs: [
    { name: 'tokenId', type: 'uint256' }, { name: 'pod', type: 'address' }, { name: 'bidId', type: 'uint256' }] },
  { type: 'function', name: 'list', stateMutability: 'nonpayable', inputs: [
    { name: 'tokenId', type: 'uint256' }, { name: 'askPrice', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'cancelListing', stateMutability: 'nonpayable', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'buyBidClaim', stateMutability: 'payable', inputs: [
    { name: 'tokenId', type: 'uint256' }, { name: 'maxAskPrice', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'buyBidClaim', stateMutability: 'payable', inputs: [
    { name: 'tokenId', type: 'uint256' }, { name: 'maxAskPrice', type: 'uint256' },
    { name: 'expectedCca', type: 'address' }], outputs: [] },
  { type: 'function', name: 'exit', stateMutability: 'nonpayable', inputs: [
    { name: 'tokenId', type: 'uint256' }, { name: 'lastFullyFilledCheckpointBlock', type: 'uint64' },
    { name: 'outbidBlock', type: 'uint64' }], outputs: [] },
  { type: 'function', name: 'finalize', stateMutability: 'nonpayable', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'withdraw', stateMutability: 'nonpayable', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'podOf', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'allowedAuction', stateMutability: 'view', inputs: [{ name: 'auction', type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'OWNER', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'POD_IMPL', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'CURRENCY', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'claims', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [
    { name: 'pod', type: 'address' }, { name: 'askPrice', type: 'uint256' }, { name: 'listed', type: 'bool' },
    { name: 'state', type: 'uint8' }, { name: 'seller', type: 'address' }] },
  { type: 'event', name: 'PodAndBidCreated', inputs: [
    { indexed: true, name: 'tokenId', type: 'uint256' }, { indexed: true, name: 'pod', type: 'address' },
    { indexed: true, name: 'cca', type: 'address' }, { indexed: false, name: 'bidId', type: 'uint256' }] },
  { type: 'event', name: 'ClaimListed', inputs: [
    { indexed: true, name: 'tokenId', type: 'uint256' }, { indexed: true, name: 'seller', type: 'address' },
    { indexed: false, name: 'askPrice', type: 'uint256' }] },
  { type: 'event', name: 'ClaimPurchased', inputs: [
    { indexed: true, name: 'tokenId', type: 'uint256' }, { indexed: true, name: 'seller', type: 'address' },
    { indexed: true, name: 'buyer', type: 'address' }, { indexed: false, name: 'price', type: 'uint256' }] },
  { type: 'event', name: 'ClaimSettled', inputs: [
    { indexed: true, name: 'tokenId', type: 'uint256' }, { indexed: true, name: 'holder', type: 'address' },
    { indexed: false, name: 'tokensOut', type: 'uint256' }, { indexed: false, name: 'currencyOut', type: 'uint256' }] },
  { type: 'event', name: 'ClaimRefunded', inputs: [
    { indexed: true, name: 'tokenId', type: 'uint256' }, { indexed: true, name: 'holder', type: 'address' },
    { indexed: false, name: 'currencyOut', type: 'uint256' }] },
] as const;

export const CCA_ABI = [
  { type: 'function', name: 'bids', stateMutability: 'view', inputs: [{ name: 'bidId', type: 'uint256' }], outputs: [
    { name: 'startBlock', type: 'uint64' }, { name: 'startCumulativeMps', type: 'uint24' },
    { name: 'exitedBlock', type: 'uint64' }, { name: 'maxPrice', type: 'uint256' }, { name: 'owner', type: 'address' },
    { name: 'amountQ96', type: 'uint256' }, { name: 'tokensFilled', type: 'uint256' }] },
  { type: 'function', name: 'clearingPrice', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'isGraduated', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'token', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'currency', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'endBlock', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  { type: 'function', name: 'claimBlock', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  { type: 'function', name: 'startBlock', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  { type: 'function', name: 'checkpoint', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'event', name: 'CheckpointUpdated', inputs: [
    { indexed: false, name: 'blockNumber', type: 'uint256' }, { indexed: false, name: 'clearingPriceQ96', type: 'uint256' },
    { indexed: false, name: 'cumulativeMps', type: 'uint24' }] },
  { type: 'event', name: 'BidSubmitted', inputs: [
    { indexed: true, name: 'id', type: 'uint256' }, { indexed: true, name: 'owner', type: 'address' },
    { indexed: false, name: 'priceQ96', type: 'uint256' }, { indexed: false, name: 'amount', type: 'uint128' }] },
] as const;

export const POD_ABI = [
  { type: 'function', name: 'bidId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'cca', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'cachedTokensFilled', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'exited', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
] as const;

export const ERC20_ABI = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
] as const;

// ------------------------------------------------------------------ helpers

export type ClaimState = 0 | 1 | 2 | 3 | 4;
export const STATE = { None: 0, Active: 1, ExitedAwaitingClaim: 2, Settled: 3, Refunded: 4 } as const;

export async function getClaim(registry: Address, tokenId: bigint) {
  const [pod, askPrice, listed, state, seller] = await publicClient.readContract({
    address: registry, abi: REGISTRY_ABI, functionName: 'claims', args: [tokenId],
  });
  return { pod, askPrice, listed, state: state as ClaimState, seller };
}

export async function getBid(cca: Address, bidId: bigint) {
  const [startBlock, startCumulativeMps, exitedBlock, maxPrice, owner, amountQ96, tokensFilled] =
    await publicClient.readContract({ address: cca, abi: CCA_ABI, functionName: 'bids', args: [bidId] });
  return { startBlock, startCumulativeMps, exitedBlock, maxPrice, owner, amountQ96, tokensFilled };
}

/// Outbid / partial detection is an OFF-CHAIN signal: compare the live clearing price to the bid's
/// max price. `tokensFilled` is not usable here (it is 0 until exit).
export async function isOutbid(cca: Address, bidId: bigint) {
  const [bid, cp] = await Promise.all([
    getBid(cca, bidId),
    publicClient.readContract({ address: cca, abi: CCA_ABI, functionName: 'clearingPrice' }),
  ]);
  return { outbid: bid.maxPrice <= cp, maxPrice: bid.maxPrice, clearingPrice: cp };
}

/// Settlement hints from `CheckpointUpdated` events. Returns the last checkpoint block at which the
/// bid was still fully filled, and the block at which it was first outbid (0 when never outbid).
export async function settlementHints(cca: Address, bidId: bigint, fromBlock?: bigint) {
  const bid = await getBid(cca, bidId);
  const start = fromBlock ?? (bid.startBlock > 5_000n ? bid.startBlock - 5_000n : 0n);

  const logs = await publicClient.getLogs({ address: cca, fromBlock: start, toBlock: 'latest' });
  const checkpointEvent = CCA_ABI.find((x) => x.type === 'event' && x.name === 'CheckpointUpdated')!;
  const checkpointTopic = toEventSelector(checkpointEvent);
  const checkpoints = logs
    .filter((l) => l.topics[0] === checkpointTopic)
    .map((l) => {
      const { args } = decodeEventLog({ abi: CCA_ABI, data: l.data, topics: l.topics });
      return args as { blockNumber: bigint; clearingPriceQ96: bigint };
    })
    .sort((a, b) => (a.blockNumber < b.blockNumber ? -1 : 1));

  // `lastFullyFilledCheckpointBlock` must be a checkpoint where the bid was still fully filled,
  // and the NEXT checkpoint must already be at/above the bid's max price (that is what makes the
  // bid "outbid"). The bid's own start block always satisfies the first half.
  let lastFullyFilled = bid.startBlock;
  let outbidBlock = 0n;

  for (const cp of checkpoints) {
    if (cp.clearingPriceQ96 < bid.maxPrice) {
      // still fully filled here: a valid `lastFullyFilled` candidate
      lastFullyFilled = cp.blockNumber;
    } else if (cp.clearingPriceQ96 > bid.maxPrice && outbidBlock === 0n) {
      // CCA requires the outbid checkpoint to be STRICTLY above the bid price, with the
      // previous checkpoint at or below it. Equality is the partial-fill checkpoint, not outbid.
      outbidBlock = cp.blockNumber;
      break;
    }
  }

  return { lastFullyFilled, outbidBlock, bid };
}

export function log(agent: string, msg: string, extra?: Record<string, unknown>) {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${agent.padEnd(10)} ${msg}`, extra ? JSON.stringify(extra) : '');
}

export function eth(v: bigint) {
  return `${formatEther(v)} ETH`;
}

export { parseEther, formatEther };
export type { Address, Hex };
