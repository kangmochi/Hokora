import { createPublicClient, http, formatEther, parseAbiItem, type Address } from 'viem';
import { sepolia } from 'viem/chains';

export const SEPOLIA_RPC_URL =
  import.meta.env.VITE_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';

export const CONTRACTS = {
  registry: (import.meta.env.VITE_REGISTRY_ADDRESS ||
    '0xB21F6C0dA9eACCec14C47101C74a30A0B32682D3') as Address,
  factory: (import.meta.env.VITE_FACTORY_ADDRESS ||
    '0xd530740eF655684c6F68816406Bd11a7Ff9Aa447') as Address,
  auction: (import.meta.env.VITE_AUCTION_ADDRESS ||
    '0x6a8ACEa22D75BBEB7CC5CFa73140f9f6952a3289') as Address,
  demoToken: (import.meta.env.VITE_DEMO_TOKEN_ADDRESS ||
    '0xD64607D2fBC8B4761F04964C18850CB8D5B1d732') as Address,
} as const;

export const ETHERSCAN_BASE = 'https://sepolia.etherscan.io';

export const publicClient = createPublicClient({
  chain: sepolia,
  transport: http(SEPOLIA_RPC_URL),
});

export const REGISTRY_ABI = [
  {
    type: 'function',
    name: 'nextTokenId',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'claims',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      { name: 'pod', type: 'address' },
      { name: 'askPrice', type: 'uint256' },
      { name: 'listed', type: 'bool' },
      { name: 'state', type: 'uint8' },
      { name: 'seller', type: 'address' },
    ],
  },
  {
    type: 'function',
    name: 'ownerOf',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'createPodAndBid',
    stateMutability: 'payable',
    inputs: [
      { name: 'cca', type: 'address' },
      { name: 'maxPriceQ96', type: 'uint256' },
      { name: 'amount', type: 'uint128' },
      { name: 'hookData', type: 'bytes' },
    ],
    outputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'pod', type: 'address' },
      { name: 'bidId', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'list',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'askPrice', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'cancelListing',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'buyBidClaim',
    stateMutability: 'payable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'maxAskPrice', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'exit',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'tokenId', type: 'uint256' },
      { name: 'lastFullyFilledCheckpointBlock', type: 'uint64' },
      { name: 'outbidBlock', type: 'uint64' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'finalize',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      { name: 'tokensOut', type: 'uint256' },
      { name: 'currencyOut', type: 'uint256' },
    ],
  },
] as const;

export const CCA_ABI = [
  { type: 'function', name: 'clearingPrice', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'isGraduated', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'startBlock', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint64' }] },
  { type: 'function', name: 'endBlock', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint64' }] },
  { type: 'function', name: 'claimBlock', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint64' }] },
] as const;

export const POD_ABI = [
  { type: 'function', name: 'bidId', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'cachedTokensFilled', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'exited', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'finalized', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
] as const;

export const CLAIM_STATE_LABELS = ['None', 'Active', 'ExitedAwaitingClaim', 'Settled', 'Refunded'] as const;

export interface LiveClaimRecord {
  tokenId: number;
  pod: Address;
  askPriceWei: bigint;
  askEth: string;
  listed: boolean;
  state: number;
  stateLabel: string;
  seller: Address;
  owner: Address | null;
  cachedTokensFilled: bigint;
  bidId: bigint;
}

export interface ActivityEvent {
  id: string;
  action: 'Created' | 'Listed' | 'Purchased' | 'Exited' | 'Finalized';
  podLabel: string;
  amount: string;
  actor: string;
  block: string;
  source: 'sepolia' | 'demo';
  txHash: string | null;
}

export const SEPOLIA_ACTIVITY_EVENTS: ActivityEvent[] = [
  {
    id: 'sep-6',
    action: 'Finalized',
    podLabel: 'BidPod #01',
    amount: 'Full Sweep',
    actor: 'Settlement Agent',
    block: '#12,267,518',
    source: 'sepolia',
    txHash: '0xf95e8a8a6241502ea8ee981d004e9bca042f7c3c0ec1b9a3ca9d9200c5aa21e4',
  },
  {
    id: 'sep-5',
    action: 'Exited',
    podLabel: 'BidPod #01',
    amount: 'CCA v2.1.0',
    actor: 'Settlement Agent',
    block: '#12,267,516',
    source: 'sepolia',
    txHash: '0x5548e9bf59888e5c7d8500873a62686f52bcec7fe338077b74898b463783bb22',
  },
  {
    id: 'sep-4',
    action: 'Purchased',
    podLabel: 'BidPod #01',
    amount: '0.0004 ETH',
    actor: 'Buyer EOA',
    block: '#12,267,473',
    source: 'sepolia',
    txHash: '0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717',
  },
  {
    id: 'sep-3',
    action: 'Listed',
    podLabel: 'BidPod #01',
    amount: '0.0004 ETH',
    actor: 'Seller EOA',
    block: '#12,267,471',
    source: 'sepolia',
    txHash: '0xfb82e76de55ccda6c8ca97bc93c2a6b96a62795381345dced670c1f5b7505c7a',
  },
  {
    id: 'sep-2',
    action: 'Created',
    podLabel: 'BidPod #01',
    amount: '0.0010 ETH',
    actor: 'Seller EOA',
    block: '#12,267,453',
    source: 'sepolia',
    txHash: '0x81fbc8c3886693767d1a31a5779cecb1d30b7aac28aabf8f78e870c9ebe693d7',
  },
];

export interface LiveProtocolSnapshot {
  blockNumber: bigint;
  startBlock: bigint;
  endBlock: bigint;
  claimBlock: bigint;
  isGraduated: boolean;
  clearingPriceQ96: bigint;
  claims: LiveClaimRecord[];
  recentLogs: ActivityEvent[];
  connected: boolean;
}

export const VERIFIED_SEPOLIA_PROOFS = [
  {
    label: 'Deploy CCABidRegistry + Factory',
    block: 12267444,
    hash: '0x078ad201b131fd01c5e9b31cf78cf3e4b0958556e4ef0bd41818be140aa2e976',
  },
  {
    label: 'Create BidPod #1 (Bid A)',
    block: 12267453,
    hash: '0x81fbc8c3886693767d1a31a5779cecb1d30b7aac28aabf8f78e870c9ebe693d7',
  },
  {
    label: 'List Claim #1 Mid-Auction (0.0004 ETH)',
    block: 12267471,
    hash: '0xfb82e76de55ccda6c8ca97bc93c2a6b96a62795381345dced670c1f5b7505c7a',
  },
  {
    label: 'Buy Claim #1 Mid-Auction (Buyer != Seller)',
    block: 12267473,
    hash: '0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717',
  },
  {
    label: 'Exit BidPod #1 on CCA v2.1.0',
    block: 12267516,
    hash: '0x5548e9bf59888e5c7d8500873a62686f52bcec7fe338077b74898b463783bb22',
  },
  {
    label: 'Finalize & Sweep Tokens to New Holder',
    block: 12267518,
    hash: '0xf95e8a8a6241502ea8ee981d004e9bca042f7c3c0ec1b9a3ca9d9200c5aa21e4',
  },
] as const;

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

const REGISTRY_EVENT_ABIS = [
  parseAbiItem('event PodAndBidCreated(uint256 indexed tokenId, address indexed pod, address indexed cca, uint256 bidId)'),
  parseAbiItem('event ClaimListed(uint256 indexed tokenId, address indexed seller, uint256 askPrice)'),
  parseAbiItem('event ClaimPurchased(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 price)'),
  parseAbiItem('event ClaimExited(uint256 indexed tokenId, uint256 tokensFilled)'),
  parseAbiItem('event ClaimSettled(uint256 indexed tokenId, address indexed holder, uint256 tokensOut, uint256 currencyOut)'),
  parseAbiItem('event ClaimRefunded(uint256 indexed tokenId, address indexed holder, uint256 currencyOut)'),
] as const;

async function fetchRecentRegistryLogs(currentBlock: bigint): Promise<ActivityEvent[]> {
  try {
    // PublicNode Sepolia supports up to 50k-block eth_getLogs windows
    const fromBlock = currentBlock > 45000n ? currentBlock - 45000n : 0n;
    const logs = await publicClient.getLogs({
      address: CONTRACTS.registry,
      events: REGISTRY_EVENT_ABIS,
      fromBlock,
      toBlock: currentBlock,
    });

    const parsed: ActivityEvent[] = logs
      .slice(-12)
      .reverse()
      .map((log, idx) => {
        const tokenId = Number((log.args as { tokenId?: bigint }).tokenId ?? 0n);
        const podLabel = tokenId > 0 ? `BidPod #0${tokenId}` : 'BidPod';
        const blockStr = log.blockNumber ? `#${log.blockNumber.toLocaleString()}` : 'Recent';
        const txHash = log.transactionHash ?? null;

        if (log.eventName === 'PodAndBidCreated') {
          return {
            id: `log-${txHash ?? idx}-created`,
            action: 'Created',
            podLabel,
            amount: 'Wrapped Bid',
            actor: shortAddr(String((log.args as { pod?: Address }).pod ?? '')),
            block: blockStr,
            source: 'sepolia',
            txHash,
          };
        }
        if (log.eventName === 'ClaimListed') {
          const ask = (log.args as { askPrice?: bigint }).askPrice ?? 0n;
          return {
            id: `log-${txHash ?? idx}-listed`,
            action: 'Listed',
            podLabel,
            amount: `${formatEther(ask)} ETH`,
            actor: shortAddr(String((log.args as { seller?: Address }).seller ?? '')),
            block: blockStr,
            source: 'sepolia',
            txHash,
          };
        }
        if (log.eventName === 'ClaimPurchased') {
          const price = (log.args as { price?: bigint }).price ?? 0n;
          return {
            id: `log-${txHash ?? idx}-purchased`,
            action: 'Purchased',
            podLabel,
            amount: `${formatEther(price)} ETH`,
            actor: shortAddr(String((log.args as { buyer?: Address }).buyer ?? '')),
            block: blockStr,
            source: 'sepolia',
            txHash,
          };
        }
        if (log.eventName === 'ClaimExited') {
          return {
            id: `log-${txHash ?? idx}-exited`,
            action: 'Exited',
            podLabel,
            amount: 'CCA v2.1.0',
            actor: 'Permissionless',
            block: blockStr,
            source: 'sepolia',
            txHash,
          };
        }
        const holder = (log.args as { holder?: Address }).holder;
        return {
          id: `log-${txHash ?? idx}-finalized`,
          action: 'Finalized',
          podLabel,
          amount: log.eventName === 'ClaimRefunded' ? 'Refund Sweep' : 'Full Sweep',
          actor: holder ? shortAddr(String(holder)) : 'Holder',
          block: blockStr,
          source: 'sepolia',
          txHash,
        };
      });

    return parsed;
  } catch {
    return [];
  }
}

export async function fetchProtocolSnapshot(): Promise<LiveProtocolSnapshot> {
  const [blockNumber, nextId, startBlock, endBlock, claimBlock, isGraduated, clearingPriceQ96] =
    await Promise.all([
      publicClient.getBlockNumber(),
      publicClient.readContract({
        address: CONTRACTS.registry,
        abi: REGISTRY_ABI,
        functionName: 'nextTokenId',
      }),
      publicClient.readContract({ address: CONTRACTS.auction, abi: CCA_ABI, functionName: 'startBlock' }),
      publicClient.readContract({ address: CONTRACTS.auction, abi: CCA_ABI, functionName: 'endBlock' }),
      publicClient.readContract({ address: CONTRACTS.auction, abi: CCA_ABI, functionName: 'claimBlock' }),
      publicClient.readContract({ address: CONTRACTS.auction, abi: CCA_ABI, functionName: 'isGraduated' }),
      publicClient.readContract({ address: CONTRACTS.auction, abi: CCA_ABI, functionName: 'clearingPrice' }),
    ]);

  const recentLogsPromise = fetchRecentRegistryLogs(blockNumber);

  const total = Math.min(Number(nextId) - 1, 12);
  const claims: LiveClaimRecord[] = [];

  for (let i = 1; i <= total; i++) {
    const [pod, askPrice, listed, state, seller] = await publicClient.readContract({
      address: CONTRACTS.registry,
      abi: REGISTRY_ABI,
      functionName: 'claims',
      args: [BigInt(i)],
    });

    let cachedTokensFilled = 0n;
    let bidId = 0n;
    let owner: Address | null = null;
    try {
      [cachedTokensFilled, bidId] = await Promise.all([
        publicClient.readContract({ address: pod, abi: POD_ABI, functionName: 'cachedTokensFilled' }),
        publicClient.readContract({ address: pod, abi: POD_ABI, functionName: 'bidId' }),
      ]);
    } catch {
      // ignore if pod view unavailable
    }

    if (state === 1 || state === 2) {
      try {
        owner = await publicClient.readContract({
          address: CONTRACTS.registry,
          abi: REGISTRY_ABI,
          functionName: 'ownerOf',
          args: [BigInt(i)],
        });
      } catch {
        owner = null;
      }
    }

    claims.push({
      tokenId: i,
      pod,
      askPriceWei: askPrice,
      askEth: askPrice > 0n ? `${formatEther(askPrice)} ETH` : '—',
      listed,
      state,
      stateLabel: CLAIM_STATE_LABELS[state] ?? 'Unknown',
      seller,
      owner,
      cachedTokensFilled,
      bidId,
    });
  }

  const recentLogs = await recentLogsPromise;

  return {
    blockNumber,
    startBlock,
    endBlock,
    claimBlock,
    isGraduated,
    clearingPriceQ96,
    claims,
    recentLogs,
    connected: true,
  };
}
