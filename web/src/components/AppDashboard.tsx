import React, { useEffect, useMemo, useState } from 'react';
import { formatEther, parseEther, type Address, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import {
  CCA_ABI,
  CONTRACTS,
  ETHERSCAN_BASE,
  REGISTRY_ABI,
  SEPOLIA_ACTIVITY_EVENTS,
  VERIFIED_SEPOLIA_PROOFS,
  publicClient,
  shortAddr,
  type ActivityEvent,
  type LiveProtocolSnapshot,
} from '../lib/contracts';

interface AppDashboardProps {
  snapshot: LiveProtocolSnapshot | null;
  loadingSnapshot: boolean;
  rpcError: string | null;
  lastSyncedAt: string | null;
  walletAddress: Address | null;
  walletChainId: number | null;
  walletClient: WalletClient | null;
  onRefresh: () => void;
  onRequireWallet: () => void;
  onSwitchToSepolia: () => void;
}

type DashboardTab = 'market' | 'portfolio' | 'proofs' | 'how-it-works';

interface DemoPod {
  id: number;
  title: string;
  locked: string;
  ask: string;
  seal: string;
  action: string;
  fn: 'buyBidClaim' | 'finalize' | 'list';
  done?: boolean;
}

interface ReceiptState {
  token: string;
  action: string;
  amount: string;
  status: string;
  source: string;
  ok: boolean;
  isSimulated: boolean;
  txHash: string | null;
}

interface PersistedDemoState {
  mode: 'sepolia' | 'demo';
  demoPods: DemoPod[];
  demoOwnedIds: number[];
  demoEvents: ActivityEvent[];
  demoReceipt: ReceiptState;
}

const DEMO_STORAGE_KEY = 'hokora:demo-state-v1';

const INITIAL_DEMO_PODS: DemoPod[] = [
  { id: 1, title: 'BidPod-01', locked: '0.0010 ETH', ask: '0.0004 ETH', seal: '売 · DEMO', action: 'Simulate Buy Claim', fn: 'buyBidClaim' },
  { id: 2, title: 'BidPod-02', locked: '0.0020 ETH', ask: '0.0008 ETH', seal: '売 · DEMO', action: 'Simulate Buy Claim', fn: 'buyBidClaim' },
  { id: 3, title: 'BidPod-03', locked: '0.0015 ETH', ask: '—', seal: '待 · EXIT', action: 'Simulate Finalize', fn: 'finalize' },
  { id: 4, title: 'BidPod-04', locked: '0.0012 ETH', ask: '—', seal: '封 · LOCKED', action: 'Simulate List', fn: 'list' },
];

const DEMO_PHASES = [
  { pill: '01 · BIDDING', phase: 'BIDDING', price: '0.0004 ETH', blk: '#12,279,858' },
  { pill: '02 · OUTBID / LISTED', phase: 'LISTED', price: '0.0004 ETH', blk: '#12,279,863' },
  { pill: '03 · EXITED', phase: 'AWAITING CLAIM', price: '0.0006 ETH', blk: '#12,279,900' },
  { pill: '04 · CLAIM OPEN', phase: 'CLAIM OPEN', price: '0.0006 ETH', blk: '#12,279,903' },
];

const PIPE_CAPTIONS = [
  'Seller Agent watches CCA CheckpointUpdated & ClearingPriceUpdated events',
  'Buyer Agent (plain EOA) checks askPrice against local budget cap (0.0005 ETH)',
  'Settlement Agent computes checkpoint hints for exit() & finalize() sweep',
];

const DEFAULT_SEPOLIA_RECEIPT: ReceiptState = {
  token: '#01',
  action: 'buyBidClaim',
  amount: '0.0004 ETH',
  status: 'Settled on Sepolia',
  source: 'SEPOLIA PROOF',
  ok: true,
  isSimulated: false,
  txHash: '0x92ad9bc6e2b2e6435d8a13b93fe42c3c9238f41ad7f0f7f8ac7443ec4abe3a9a',
};

const DEFAULT_DEMO_RECEIPT: ReceiptState = {
  token: '—',
  action: 'Select a Demo Claim',
  amount: '—',
  status: 'Demo Ready',
  source: 'DEMO MODE',
  ok: true,
  isSimulated: true,
  txHash: null,
};

function loadPersistedDemo(): PersistedDemoState | null {
  try {
    const raw = window.sessionStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDemoState>;
    if (
      (parsed.mode === 'sepolia' || parsed.mode === 'demo') &&
      Array.isArray(parsed.demoPods) &&
      Array.isArray(parsed.demoOwnedIds) &&
      Array.isArray(parsed.demoEvents)
    ) {
      return {
        mode: parsed.mode,
        demoPods: parsed.demoPods,
        demoOwnedIds: parsed.demoOwnedIds,
        demoEvents: parsed.demoEvents,
        demoReceipt: parsed.demoReceipt ?? DEFAULT_DEMO_RECEIPT,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function AppDashboard({
  snapshot,
  loadingSnapshot,
  rpcError,
  lastSyncedAt,
  walletAddress,
  walletChainId,
  walletClient,
  onRefresh,
  onRequireWallet,
  onSwitchToSepolia,
}: AppDashboardProps) {
  const initialPersisted = useMemo(() => loadPersistedDemo(), []);

  const [tab, setTab] = useState<DashboardTab>('market');
  const [mode, setMode] = useState<'sepolia' | 'demo'>(initialPersisted?.mode ?? 'sepolia');
  const [scrubber, setScrubber] = useState(1);
  const [pipeIdx, setPipeIdx] = useState(1);
  const [demoPods, setDemoPods] = useState<DemoPod[]>(initialPersisted?.demoPods ?? INITIAL_DEMO_PODS);
  const [demoOwnedIds, setDemoOwnedIds] = useState<number[]>(initialPersisted?.demoOwnedIds ?? []);
  const [demoEvents, setDemoEvents] = useState<ActivityEvent[]>(initialPersisted?.demoEvents ?? []);
  const [liveEvents, setLiveEvents] = useState<ActivityEvent[]>([]);
  const [busyPodId, setBusyPodId] = useState<number | null>(null);
  const [policyAllow, setPolicyAllow] = useState(true);
  const [txError, setTxError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createAuction, setCreateAuction] = useState<string>(CONTRACTS.auction);
  const [createAmountEth, setCreateAmountEth] = useState('0.001');
  const [createMaxPriceQ96, setCreateMaxPriceQ96] = useState('158456325028528675187087900672');
  const [creatingBid, setCreatingBid] = useState(false);
  const [receiptKey, setReceiptKey] = useState(0);
  const [sepoliaReceipt, setSepoliaReceipt] = useState<ReceiptState>(DEFAULT_SEPOLIA_RECEIPT);
  const [demoReceipt, setDemoReceipt] = useState<ReceiptState>(
    initialPersisted?.demoReceipt ?? DEFAULT_DEMO_RECEIPT
  );

  // Persist demo state & mode across page refreshes (Audit Low #4)
  useEffect(() => {
    try {
      const payload: PersistedDemoState = {
        mode,
        demoPods,
        demoOwnedIds,
        demoEvents,
        demoReceipt,
      };
      window.sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [mode, demoPods, demoOwnedIds, demoEvents, demoReceipt]);

  const handleResetDemo = () => {
    setDemoPods(INITIAL_DEMO_PODS);
    setDemoOwnedIds([]);
    setDemoEvents([]);
    setDemoReceipt(DEFAULT_DEMO_RECEIPT);
    setReceiptKey((k) => k + 1);
    setTxError(null);
  };

  const receipt = mode === 'demo' ? demoReceipt : sepoliaReceipt;

  const wrongNetwork = Boolean(walletAddress && walletChainId !== null && walletChainId !== sepolia.id);
  const allClaims = snapshot?.claims ?? [];
  const activeListings = allClaims.filter((c) => c.state === 1 || c.state === 2);
  const pendingSettlement = allClaims.filter((c) => c.state === 2);
  const historicalPods = allClaims.filter((c) => c.state === 3 || c.state === 4);

  const myClaims = useMemo(() => {
    if (!walletAddress) return [];
    const target = walletAddress.toLowerCase();
    return activeListings.filter(
      (c) => c.owner?.toLowerCase() === target || c.seller.toLowerCase() === target
    );
  }, [activeListings, walletAddress]);

  const demoOwnedPods = useMemo(
    () => demoPods.filter((p) => demoOwnedIds.includes(p.id)),
    [demoPods, demoOwnedIds]
  );

  const activityFeed = useMemo(() => {
    const rpcLogs = snapshot?.recentLogs ?? [];
    const seen = new Set<string>();
    const dedup = (items: ActivityEvent[]) =>
      items.filter((ev) => {
        const key = ev.txHash ? `${ev.txHash.toLowerCase()}-${ev.action}` : ev.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    if (mode === 'demo') {
      return dedup([...demoEvents, ...rpcLogs, ...SEPOLIA_ACTIVITY_EVENTS]).slice(0, 8);
    }
    return dedup([...liveEvents, ...rpcLogs, ...SEPOLIA_ACTIVITY_EVENTS]).slice(0, 8);
  }, [mode, demoEvents, liveEvents, snapshot?.recentLogs]);

  const pushReceipt = (next: ReceiptState) => {
    if (next.isSimulated) {
      setDemoReceipt(next);
    } else {
      setSepoliaReceipt(next);
    }
    setReceiptKey((k) => k + 1);
  };

  const handleDemoAction = (pod: DemoPod) => {
    const amount = pod.ask === '—' ? pod.locked : pod.ask;
    setBusyPodId(pod.id);
    pushReceipt({
      token: `#0${pod.id}`,
      action: pod.fn,
      amount,
      status: 'Simulating...',
      source: 'DEMO MODE',
      ok: true,
      isSimulated: true,
      txHash: null,
    });

    setTimeout(() => {
      setDemoPods((prev) =>
        prev.map((p) =>
          p.id === pod.id
            ? {
                ...p,
                done: true,
                seal:
                  pod.fn === 'finalize'
                    ? '済 · SETTLED'
                    : pod.fn === 'buyBidClaim'
                    ? '済 · OWNED'
                    : '済 · SIMULATED',
              }
            : p
        )
      );
      if (pod.fn === 'buyBidClaim') {
        setDemoOwnedIds((prev) => (prev.includes(pod.id) ? prev : [pod.id, ...prev]));
      } else if (pod.fn === 'finalize') {
        setDemoOwnedIds((prev) => prev.filter((id) => id !== pod.id));
      }
      setBusyPodId(null);

      const actionLabel: ActivityEvent['action'] =
        pod.fn === 'buyBidClaim' ? 'Purchased' : pod.fn === 'finalize' ? 'Finalized' : 'Listed';

      setDemoEvents((prev) => [
        {
          id: `demo-${Date.now()}-${pod.id}`,
          action: actionLabel,
          podLabel: `BidPod #0${pod.id}`,
          amount,
          actor: 'Demo Session',
          block: DEMO_PHASES[scrubber].blk,
          source: 'demo',
          txHash: null,
        },
        ...prev,
      ]);

      pushReceipt({
        token: `#0${pod.id}`,
        action: pod.fn,
        amount,
        status: 'Simulated',
        source: 'DEMO MODE',
        ok: true,
        isSimulated: true,
        txHash: null,
      });
    }, 450);
  };

  const handleLiveWrite = async (
    tokenId: number,
    fn: 'buyBidClaim' | 'list' | 'finalize',
    askWei: bigint
  ) => {
    setTxError(null);
    if (!walletClient || !walletAddress) {
      onRequireWallet();
      return;
    }
    if (wrongNetwork) {
      onSwitchToSepolia();
      return;
    }
    try {
      setBusyPodId(tokenId);
      let hash: `0x${string}`;
      if (fn === 'buyBidClaim') {
        hash = await walletClient.writeContract({
          address: CONTRACTS.registry,
          abi: REGISTRY_ABI,
          functionName: 'buyBidClaim',
          args: [BigInt(tokenId), askWei, CONTRACTS.auction],
          value: askWei,
          account: walletAddress,
          chain: sepolia,
        });
      } else if (fn === 'list') {
        hash = await walletClient.writeContract({
          address: CONTRACTS.registry,
          abi: REGISTRY_ABI,
          functionName: 'list',
          args: [BigInt(tokenId), parseEther('0.0005')],
          account: walletAddress,
          chain: sepolia,
        });
      } else {
        hash = await walletClient.writeContract({
          address: CONTRACTS.registry,
          abi: REGISTRY_ABI,
          functionName: 'finalize',
          args: [BigInt(tokenId)],
          account: walletAddress,
          chain: sepolia,
        });
      }

      const amountLabel = askWei > 0n ? `${formatEther(askWei)} ETH` : '0 ETH';
      const actionLabel: ActivityEvent['action'] =
        fn === 'buyBidClaim' ? 'Purchased' : fn === 'finalize' ? 'Finalized' : 'Listed';

      setLiveEvents((prev) => [
        {
          id: `live-${Date.now()}-${tokenId}`,
          action: actionLabel,
          podLabel: `BidPod #0${tokenId}`,
          amount: amountLabel,
          actor: shortAddr(walletAddress),
          block: snapshot ? `#${snapshot.blockNumber.toLocaleString()}` : 'Pending',
          source: 'sepolia',
          txHash: hash,
        },
        ...prev,
      ]);

      pushReceipt({
        token: `#0${tokenId}`,
        action: fn,
        amount: amountLabel,
        status: 'Submitted on Sepolia',
        source: 'SEPOLIA TX',
        ok: true,
        isSimulated: false,
        txHash: hash,
      });
      onRefresh();
    } catch (err) {
      setTxError(err instanceof Error ? err.message.slice(0, 140) : 'Transaction rejected.');
    } finally {
      setBusyPodId(null);
    }
  };

  const isDefaultAuctionEnded = Boolean(
    createAuction.trim().toLowerCase() === CONTRACTS.auction.toLowerCase() &&
      (!snapshot || snapshot.blockNumber >= snapshot.endBlock)
  );

  const handleCreateBidPod = async (e: React.FormEvent) => {
    e.preventDefault();
    setTxError(null);
    const amountNum = Number(createAmountEth);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setTxError('Enter a valid positive ETH bid amount.');
      return;
    }

    if (mode === 'demo') {
      const nextId = demoPods.reduce((max, p) => Math.max(max, p.id), 0) + 1;
      const lockedLabel = `${amountNum.toFixed(4)} ETH`;
      setCreatingBid(true);
      pushReceipt({
        token: `#0${nextId}`,
        action: 'createPodAndBid',
        amount: lockedLabel,
        status: 'Simulating...',
        source: 'DEMO MODE',
        ok: true,
        isSimulated: true,
        txHash: null,
      });
      setTimeout(() => {
        setDemoPods((prev) => [
          {
            id: nextId,
            title: `BidPod-0${nextId}`,
            locked: lockedLabel,
            ask: '—',
            seal: '封 · OWNED',
            action: 'Simulate List',
            fn: 'list',
          },
          ...prev,
        ]);
        setDemoOwnedIds((prev) => [nextId, ...prev]);
        setDemoEvents((prev) => [
          {
            id: `demo-create-${Date.now()}-${nextId}`,
            action: 'Created',
            podLabel: `BidPod #0${nextId}`,
            amount: lockedLabel,
            actor: 'Demo Session',
            block: DEMO_PHASES[scrubber].blk,
            source: 'demo',
            txHash: null,
          },
          ...prev,
        ]);
        pushReceipt({
          token: `#0${nextId}`,
          action: 'createPodAndBid',
          amount: lockedLabel,
          status: 'Simulated',
          source: 'DEMO MODE',
          ok: true,
          isSimulated: true,
          txHash: null,
        });
        setCreatingBid(false);
        setCreateOpen(false);
      }, 450);
      return;
    }

    // Audit Medium #1: Hard guard BEFORE requesting any wallet signature on ended auctions
    const auctionAddr = createAuction.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(auctionAddr)) {
      setTxError('Enter a valid Sepolia Uniswap CCA v2.1.0 contract address (0x...).');
      return;
    }
    if (isDefaultAuctionEnded) {
      setTxError(
        `Sepolia Auction #1 has already ended at block #${snapshot?.endBlock.toLocaleString() ?? '12,279,897'}. Enter an open Sepolia CCA v2.1.0 auction address or switch to Demo mode.`
      );
      return;
    }

    if (!walletClient || !walletAddress) {
      onRequireWallet();
      return;
    }
    if (wrongNetwork) {
      onSwitchToSepolia();
      return;
    }

    try {
      setCreatingBid(true);
      // Pre-flight check on target CCA auction endBlock before prompting wallet signature
      const [currentBlk, targetEndBlock] = await Promise.all([
        publicClient.getBlockNumber(),
        publicClient.readContract({
          address: auctionAddr as Address,
          abi: CCA_ABI,
          functionName: 'endBlock',
        }),
      ]);
      if (currentBlk >= targetEndBlock) {
        setTxError(
          `Auction ${shortAddr(auctionAddr)} already ended at block #${targetEndBlock.toLocaleString()}. No signature requested.`
        );
        return;
      }

      const amountWei = parseEther(createAmountEth.trim());
      const maxPrice = BigInt(createMaxPriceQ96.trim() || '0');
      const hash = await walletClient.writeContract({
        address: CONTRACTS.registry,
        abi: REGISTRY_ABI,
        functionName: 'createPodAndBid',
        args: [auctionAddr as Address, maxPrice, amountWei, '0x'],
        value: amountWei,
        account: walletAddress,
        chain: sepolia,
      });
      const amountLabel = `${formatEther(amountWei)} ETH`;
      setLiveEvents((prev) => [
        {
          id: `live-create-${Date.now()}`,
          action: 'Created',
          podLabel: 'New BidPod',
          amount: amountLabel,
          actor: shortAddr(walletAddress),
          block: snapshot ? `#${snapshot.blockNumber.toLocaleString()}` : 'Pending',
          source: 'sepolia',
          txHash: hash,
        },
        ...prev,
      ]);
      pushReceipt({
        token: 'NEW',
        action: 'createPodAndBid',
        amount: amountLabel,
        status: 'Submitted on Sepolia',
        source: 'SEPOLIA TX',
        ok: true,
        isSimulated: false,
        txHash: hash,
      });
      setCreateOpen(false);
      onRefresh();
    } catch (err) {
      setTxError(err instanceof Error ? err.message.slice(0, 140) : 'Transaction rejected.');
    } finally {
      setCreatingBid(false);
    }
  };

  const phaseMeta = DEMO_PHASES[scrubber];
  const remainingDemoPods = demoPods.filter((p) => !p.done).length;
  const isDemoContext = mode === 'demo' && (tab === 'market' || tab === 'portfolio');
  const myClaimsBadgeCount = mode === 'demo' ? demoOwnedPods.length : myClaims.length;
  const showMyClaimsCount = mode === 'demo' || Boolean(walletAddress);

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-5">
      {rpcError && (
        <div
          role="alert"
          className="p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs mono"
          style={{
            background: 'var(--amber-soft)',
            border: '1px solid var(--amber)',
            color: 'var(--amber)',
          }}
        >
          <span>
            <strong>Sepolia RPC unavailable:</strong> {rpcError}. On-chain data may be stale.
          </span>
          <button
            onClick={onRefresh}
            className="min-h-[44px] px-4 py-2 rounded-xl font-semibold cursor-pointer"
            style={{ background: 'var(--amber)', color: '#090A0E' }}
          >
            Retry Sync
          </button>
        </div>
      )}

      {wrongNetwork && (
        <div
          role="alert"
          className="p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs mono"
          style={{
            background: 'var(--accent-soft)',
            border: '1px solid var(--accent)',
            color: 'var(--accent)',
          }}
        >
          <span>
            Wrong network (Chain ID {walletChainId}). Switch to Ethereum Sepolia (11155111) to
            execute on-chain actions.
          </span>
          <button
            onClick={onSwitchToSepolia}
            className="min-h-[44px] px-4 py-2 rounded-xl font-semibold cursor-pointer"
            style={{ background: 'var(--accent-btn)', color: '#fff' }}
          >
            Switch to Sepolia
          </button>
        </div>
      )}

      {txError && (
        <div
          role="alert"
          className="p-3 rounded-2xl text-xs mono"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          {txError}
        </div>
      )}

      {/* Accessible ARIA Tablist + >=44px Dashboard Controls */}
      <div
        className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b"
        style={{ borderColor: 'var(--line)' }}
      >
        <div
          role="tablist"
          aria-label="Dashboard sections"
          className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full lg:w-auto"
        >
          {(
            [
              { id: 'market', label: 'Marketplace' },
              {
                id: 'portfolio',
                label: `My Claims${showMyClaimsCount ? ` (${myClaimsBadgeCount})` : ''}`,
              },
              { id: 'proofs', label: 'Proof & Contracts' },
              { id: 'how-it-works', label: 'How It Works' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                id={`tab-${item.id}`}
                aria-selected={active}
                aria-controls={`panel-${item.id}`}
                onClick={() => setTab(item.id)}
                className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-center cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--pill-bg)' : 'var(--bg-elev)',
                  color: active ? 'var(--pill-ink)' : 'var(--ink-2)',
                  border: active ? '1px solid transparent' : '1px solid var(--line)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="min-h-[44px] px-3.5 py-2 rounded-full text-xs mono font-semibold inline-flex items-center gap-2"
            style={{
              background: isDemoContext
                ? 'var(--accent-soft)'
                : rpcError
                ? 'var(--amber-soft)'
                : 'var(--emerald-soft)',
              color: isDemoContext
                ? 'var(--accent)'
                : rpcError
                ? 'var(--amber)'
                : 'var(--emerald)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                background: isDemoContext
                  ? 'var(--accent)'
                  : rpcError
                  ? 'var(--amber)'
                  : 'var(--emerald)',
              }}
            />
            {isDemoContext
              ? 'DEMO MODE · SIMULATED'
              : rpcError
              ? 'SEPOLIA · RPC STALE'
              : 'SEPOLIA · ON-CHAIN'}
          </span>

          {(tab === 'market' || tab === 'portfolio') && (
            <div
              className="p-0.5 rounded-full flex text-xs mono"
              style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)' }}
            >
              <button
                aria-pressed={mode === 'sepolia'}
                onClick={() => setMode('sepolia')}
                className="min-h-[44px] px-3.5 py-1.5 rounded-full cursor-pointer transition-all"
                style={{
                  background: mode === 'sepolia' ? 'var(--pill-bg)' : 'transparent',
                  color: mode === 'sepolia' ? 'var(--pill-ink)' : 'var(--muted)',
                  fontWeight: mode === 'sepolia' ? 600 : 400,
                }}
              >
                Sepolia
              </button>
              <button
                aria-pressed={mode === 'demo'}
                onClick={() => setMode('demo')}
                className="min-h-[44px] px-3.5 py-1.5 rounded-full cursor-pointer transition-all"
                style={{
                  background: mode === 'demo' ? 'var(--pill-bg)' : 'transparent',
                  color: mode === 'demo' ? 'var(--pill-ink)' : 'var(--muted)',
                  fontWeight: mode === 'demo' ? 600 : 400,
                }}
              >
                Demo
              </button>
            </div>
          )}

          <button
            onClick={onRefresh}
            className="min-h-[44px] px-3.5 py-2 rounded-full text-xs mono cursor-pointer"
            style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
          >
            {loadingSnapshot ? 'Syncing...' : '↻ Sync'}
          </button>

          {tab === 'market' && (
            <button
              aria-expanded={createOpen}
              onClick={() => setCreateOpen((o) => !o)}
              className="min-h-[44px] px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer"
              style={{
                background: createOpen ? 'var(--pill-bg)' : 'var(--accent-soft)',
                color: createOpen ? 'var(--pill-ink)' : 'var(--accent)',
                border: '1px solid var(--accent)',
              }}
            >
              {createOpen ? 'Close Form' : '+ Create BidPod'}
            </button>
          )}
        </div>
      </div>

      {tab === 'market' && createOpen && (
        <form onSubmit={handleCreateBidPod} className="card-soft p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold font-display">
                {mode === 'demo' ? 'Create Simulated BidPod' : 'Create BidPod on Sepolia'}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                {mode === 'demo'
                  ? 'Wrap a simulated bid into a new Demo BidPod claim (gas-free).'
                  : 'Deploy an isolated EIP-1167 BidPod clone, submit a CCA bid, and mint an ERC-721 claim.'}
              </p>
            </div>
            <span
              className="text-xs mono"
              style={{ color: mode === 'demo' ? 'var(--amber)' : 'var(--emerald)' }}
            >
              {mode === 'demo' ? 'LOCAL SIMULATION' : 'createPodAndBid()'}
            </span>
          </div>

          {mode === 'sepolia' && isDefaultAuctionEnded && (
            <div
              role="status"
              className="p-3 rounded-xl text-xs mono"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              Sepolia Auction #1 ({shortAddr(CONTRACTS.auction)}) ended at block #
              {snapshot ? snapshot.endBlock.toLocaleString() : '12,279,897'}. Paste an open Sepolia
              Uniswap CCA v2.1.0 auction address below, or switch to Demo mode to test gas-free.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs mono">
            {mode === 'sepolia' && (
              <label className="space-y-1.5 sm:col-span-2">
                <span style={{ color: 'var(--muted)' }}>CCA Auction Address (Sepolia)</span>
                <input
                  type="text"
                  value={createAuction}
                  onChange={(e) => setCreateAuction(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl"
                  style={{
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--line-hi)',
                    color: 'var(--ink)',
                  }}
                />
              </label>
            )}
            <label className={`space-y-1.5 ${mode === 'demo' ? 'sm:col-span-3' : ''}`}>
              <span style={{ color: 'var(--muted)' }}>Bid Amount (ETH)</span>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                value={createAmountEth}
                onChange={(e) => setCreateAmountEth(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl"
                style={{
                  background: 'var(--bg-elev)',
                  border: '1px solid var(--line-hi)',
                  color: 'var(--ink)',
                }}
              />
            </label>
            {mode === 'sepolia' && (
              <label className="space-y-1.5 sm:col-span-3">
                <span style={{ color: 'var(--muted)' }}>Max Clearing Price (Q96)</span>
                <input
                  type="text"
                  value={createMaxPriceQ96}
                  onChange={(e) => setCreateMaxPriceQ96(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl"
                  style={{
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--line-hi)',
                    color: 'var(--ink)',
                  }}
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={creatingBid || (mode === 'sepolia' && (wrongNetwork || isDefaultAuctionEnded))}
              className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent-btn)', color: '#fff' }}
            >
              {creatingBid
                ? mode === 'demo'
                  ? 'Simulating...'
                  : 'Checking Auction...'
                : mode === 'demo'
                ? 'Simulate Create BidPod'
                : 'Submit Wrapped Bid on Sepolia'}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs mono cursor-pointer"
              style={{ background: 'var(--bg-elev)', color: 'var(--ink-2)' }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: MARKETPLACE */}
      {tab === 'market' && (
        <div
          role="tabpanel"
          id="panel-market"
          aria-labelledby="tab-market"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-8 space-y-6">
            {mode === 'sepolia' ? (
              activeListings.length === 0 ? (
                <section className="card-soft p-6 sm:p-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h1 className="text-lg sm:text-xl font-semibold font-display">
                      {rpcError
                        ? 'Unable to load Sepolia listings'
                        : 'No claims available to buy right now'}
                    </h1>
                    <span className="text-xs mono" style={{ color: 'var(--muted)' }}>
                      {snapshot ? 'totalSupply() = 0' : 'RPC offline'}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                    {rpcError
                      ? 'Sepolia RPC did not respond. Retry sync above or explore the gas-free Interactive Demo offline.'
                      : 'Sepolia Auction #1 has already graduated and all BidPod claims were finalized and swept to their latest holders. Try the Interactive Demo to simulate buying, listing, and settling claims without gas.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <button
                      onClick={() => setMode('demo')}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-btn)', color: '#fff' }}
                    >
                      Try Interactive Demo →
                    </button>
                    <button
                      onClick={() => setTab('proofs')}
                      className="min-h-[44px] px-2 py-2 text-xs mono underline cursor-pointer"
                      style={{ color: 'var(--ink-2)' }}
                    >
                      View settled Sepolia proofs
                    </button>
                  </div>
                </section>
              ) : (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h1 className="text-lg font-semibold font-display">
                      Available Claims ({activeListings.length})
                    </h1>
                    <span className="text-xs mono" style={{ color: 'var(--muted)' }}>
                      Sepolia On-Chain
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {activeListings.map((c) => (
                      <div key={c.tokenId} className="card-soft p-5 space-y-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                              Claim #{c.tokenId} · {shortAddr(c.pod)}
                            </div>
                            <div className="text-base font-semibold font-display mt-0.5">
                              BidPod-0{c.tokenId}
                            </div>
                          </div>
                          <span className="hanko">{c.listed ? '売 · LISTED' : '封 · ACTIVE'}</span>
                        </div>
                        <div
                          className="grid grid-cols-2 gap-3 py-3 border-y text-xs mono"
                          style={{ borderColor: 'var(--line)' }}
                        >
                          <div>
                            <div style={{ color: 'var(--muted)' }}>Status</div>
                            <div className="font-semibold mt-0.5">{c.stateLabel}</div>
                          </div>
                          <div>
                            <div style={{ color: 'var(--muted)' }}>Ask Price</div>
                            <div className="font-semibold mt-0.5" style={{ color: 'var(--accent)' }}>
                              {c.askEth}
                            </div>
                          </div>
                        </div>
                        <button
                          disabled={busyPodId === c.tokenId || wrongNetwork}
                          onClick={() =>
                            handleLiveWrite(
                              c.tokenId,
                              c.state === 2 ? 'finalize' : c.listed ? 'buyBidClaim' : 'list',
                              c.askPriceWei
                            )
                          }
                          className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                          style={{ background: 'var(--accent-btn)', color: '#fff' }}
                        >
                          {busyPodId === c.tokenId
                            ? 'Waiting Signature...'
                            : c.state === 2
                            ? 'Finalize & Sweep'
                            : c.listed
                            ? `Buy Claim (${c.askEth})`
                            : 'List Claim (0.0005 ETH)'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )
            ) : (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="text-lg font-semibold font-display">
                      Interactive Demo Marketplace
                    </h1>
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>
                      Simulated claims saved in this browser session · No wallet or gas required
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs mono" style={{ color: 'var(--accent)' }}>
                      {remainingDemoPods} open
                    </span>
                    <button
                      onClick={handleResetDemo}
                      className="min-h-[44px] px-3 py-1.5 rounded-xl text-xs mono cursor-pointer"
                      style={{
                        background: 'var(--bg-elev)',
                        border: '1px solid var(--line)',
                        color: 'var(--ink-2)',
                      }}
                    >
                      Reset Demo
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {demoPods.map((p) => (
                    <div key={p.id} className="card-soft p-5 space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                            Demo Claim #0{p.id}
                          </div>
                          <div className="text-base font-semibold font-display mt-0.5">
                            {p.title}
                          </div>
                        </div>
                        <span
                          className="hanko"
                          style={{
                            borderColor: p.done ? 'var(--emerald)' : 'var(--accent)',
                            color: p.done ? 'var(--emerald)' : 'var(--accent)',
                          }}
                        >
                          {p.seal}
                        </span>
                      </div>
                      <div
                        className="grid grid-cols-2 gap-3 py-3 border-y text-xs mono"
                        style={{ borderColor: 'var(--line)' }}
                      >
                        <div>
                          <div style={{ color: 'var(--muted)' }}>Locked Bid</div>
                          <div className="font-semibold mt-0.5">{p.locked}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--muted)' }}>Demo Ask</div>
                          <div
                            className="font-semibold mt-0.5"
                            style={{ color: p.ask === '—' ? 'var(--ink)' : 'var(--accent)' }}
                          >
                            {p.ask}
                          </div>
                        </div>
                      </div>
                      <button
                        disabled={Boolean(p.done) || busyPodId === p.id}
                        onClick={() => handleDemoAction(p)}
                        className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                        style={{
                          background: p.done ? 'var(--emerald-soft)' : 'var(--accent-btn)',
                          color: p.done ? 'var(--emerald)' : '#fff',
                        }}
                      >
                        {busyPodId === p.id ? (
                          <span>Simulating...</span>
                        ) : p.done ? (
                          <span>✓ Simulated</span>
                        ) : (
                          <span>{p.action}</span>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="card-soft p-5">
              <div
                className="flex items-center justify-between pb-3 border-b"
                style={{ borderColor: 'var(--line)' }}
              >
                <h2 className="text-sm font-semibold font-display">
                  Portfolio &amp; Protocol Summary
                </h2>
                {lastSyncedAt && !rpcError && (
                  <span className="text-xs mono" style={{ color: 'var(--muted)' }}>
                    Synced {lastSyncedAt}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4">
                <div>
                  <div className="text-xs" style={{ color: 'var(--muted)' }}>
                    Available to Buy
                  </div>
                  <div className="text-lg font-semibold mono mt-1">
                    {mode === 'demo'
                      ? `${remainingDemoPods} Demo`
                      : snapshot
                      ? `${activeListings.length} Claims`
                      : 'Unavailable'}
                  </div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--muted)' }}>
                    {mode === 'demo' ? 'Your Demo Claims' : 'Your Active Claims'}
                  </div>
                  <div className="text-lg font-semibold mono mt-1">
                    {mode === 'demo'
                      ? `${demoOwnedPods.length} Owned`
                      : walletAddress
                      ? `${myClaims.length} Owned`
                      : 'Not Connected'}
                  </div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--muted)' }}>
                    Pending Settlement
                  </div>
                  <div
                    className="text-lg font-semibold mono mt-1"
                    style={{ color: pendingSettlement.length > 0 ? 'var(--amber)' : 'var(--ink)' }}
                  >
                    {snapshot ? `${pendingSettlement.length} Awaiting` : 'Unavailable'}
                  </div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--muted)' }}>
                    {mode === 'demo' ? 'Replay Block' : 'Sepolia Block'}
                  </div>
                  <div className="text-lg font-semibold mono mt-1">
                    {mode === 'demo'
                      ? phaseMeta.blk
                      : snapshot
                      ? `#${snapshot.blockNumber.toLocaleString()}`
                      : 'Unavailable'}
                  </div>
                </div>
              </div>
            </section>

            <section className="card-soft p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold font-display">Recent Activity</h2>
                <span className="text-xs mono" style={{ color: 'var(--muted)' }}>
                  {mode === 'demo'
                    ? 'Demo + Live Sepolia Logs'
                    : snapshot && snapshot.recentLogs.length > 0
                    ? 'Live Sepolia eth_getLogs'
                    : 'Sepolia On-Chain Events'}
                </span>
              </div>

              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {activityFeed.map((ev) => (
                  <div
                    key={ev.id}
                    className="py-1.5 flex flex-wrap items-center justify-between gap-3 text-xs mono"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <div className="flex items-center gap-3 min-w-0 py-1.5">
                      <span
                        className="px-2 py-0.5 rounded-md font-semibold shrink-0"
                        style={{
                          background:
                            ev.source === 'demo'
                              ? 'var(--amber-soft)'
                              : ev.action === 'Finalized'
                              ? 'var(--emerald-soft)'
                              : 'var(--bg-elev)',
                          color:
                            ev.source === 'demo'
                              ? 'var(--amber)'
                              : ev.action === 'Finalized'
                              ? 'var(--emerald)'
                              : 'var(--ink)',
                        }}
                      >
                        {ev.action}
                      </span>
                      <span className="font-semibold">{ev.podLabel}</span>
                      <span style={{ color: 'var(--ink-2)' }}>{ev.amount}</span>
                      <span className="hidden sm:inline" style={{ color: 'var(--muted)' }}>
                        · {ev.actor}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span style={{ color: 'var(--muted)' }}>{ev.block}</span>
                      {ev.source === 'sepolia' && ev.txHash ? (
                        <a
                          href={`${ETHERSCAN_BASE}/tx/${ev.txHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`View ${ev.action} ${ev.podLabel} transaction at block ${ev.block} on Sepolia Etherscan`}
                          className="min-h-[44px] inline-flex items-center px-2 underline"
                          style={{ color: 'var(--emerald)' }}
                        >
                          Sepolia ↗
                        </a>
                      ) : (
                        <span
                          className="min-h-[44px] inline-flex items-center px-2"
                          style={{ color: 'var(--amber)' }}
                        >
                          DEMO · NO TX
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="lg:col-span-4 space-y-4">
            <div className="card-soft p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold font-display">Latest Receipt</h2>
                <span
                  className="text-[11px] mono px-2 py-0.5 rounded-full"
                  style={{
                    background: receipt.isSimulated ? 'var(--amber-soft)' : 'var(--emerald-soft)',
                    color: receipt.isSimulated ? 'var(--amber)' : 'var(--emerald)',
                  }}
                >
                  {receipt.isSimulated ? 'Simulated' : 'On-Chain'}
                </span>
              </div>

              <div
                key={receiptKey}
                className="rounded-xl p-4 space-y-3 mono text-xs receipt-print"
                style={{ background: 'var(--bg-elev)', border: '1px dashed var(--line-hi)' }}
              >
                <div
                  className="flex items-center justify-between pb-2.5 border-b"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="font-semibold tracking-widest">HOKORA · 祠</span>
                  <span style={{ color: receipt.ok ? 'var(--emerald)' : 'var(--accent)' }}>
                    {receipt.status}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--muted)' }}>Token</span>
                    <span>{receipt.token}</span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--muted)' }}>Action</span>
                    <span>{receipt.action}</span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--muted)' }}>Amount</span>
                    <span>{receipt.amount}</span>
                  </div>
                </div>
                <div
                  className="pt-2.5 border-t flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--line)' }}
                >
                  {!receipt.isSimulated && receipt.txHash ? (
                    <a
                      href={`${ETHERSCAN_BASE}/tx/${receipt.txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View receipt transaction ${shortAddr(receipt.txHash)} on Sepolia Etherscan`}
                      className="min-h-[44px] inline-flex items-center text-[11px] underline"
                      style={{ color: 'var(--emerald)' }}
                    >
                      TX {shortAddr(receipt.txHash)} ↗
                    </a>
                  ) : (
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                      LOCAL SIMULATION · NO TX
                    </span>
                  )}
                  <span
                    className="hanko"
                    style={{
                      borderColor: receipt.ok ? 'var(--emerald)' : 'var(--accent)',
                      color: receipt.ok ? 'var(--emerald)' : 'var(--accent)',
                    }}
                  >
                    {receipt.ok ? '済 · OK' : '拒 · SKIP'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => setTab('proofs')}
                  className="min-h-[44px] px-3 py-2 rounded-xl text-xs mono cursor-pointer"
                  style={{
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--line)',
                    color: 'var(--ink-2)',
                  }}
                >
                  Sepolia Proofs
                </button>
                <button
                  onClick={() => setTab('how-it-works')}
                  className="min-h-[44px] px-3 py-2 rounded-xl text-xs mono cursor-pointer"
                  style={{
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--line)',
                    color: 'var(--ink-2)',
                  }}
                >
                  How It Works
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: MY CLAIMS (Consistent Demo Ownership + Live Sepolia Ownership) */}
      {tab === 'portfolio' && (
        <section
          role="tabpanel"
          id="panel-portfolio"
          aria-labelledby="tab-portfolio"
          className="space-y-5"
        >
          {mode === 'demo' ? (
            demoOwnedPods.length === 0 ? (
              <div className="card-soft p-7 max-w-2xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h1 className="text-lg font-semibold font-display">No simulated claims owned yet</h1>
                  <span className="text-xs mono" style={{ color: 'var(--amber)' }}>
                    DEMO MODE · SIMULATED
                  </span>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                  Buy a Demo BidPod or click <strong>+ Create BidPod</strong> in the Demo
                  Marketplace to see your simulated claims tracked here.
                </p>
                <button
                  onClick={() => setTab('market')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer"
                  style={{ background: 'var(--accent-btn)', color: '#fff' }}
                >
                  Browse Demo Marketplace →
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="text-lg font-semibold font-display">
                      My Simulated Claims ({demoOwnedPods.length})
                    </h1>
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>
                      Local browser session portfolio · Saved across page refresh
                    </p>
                  </div>
                  <button
                    onClick={handleResetDemo}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs mono cursor-pointer"
                    style={{
                      background: 'var(--bg-elev)',
                      border: '1px solid var(--line)',
                      color: 'var(--ink-2)',
                    }}
                  >
                    Reset Demo
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {demoOwnedPods.map((p) => (
                    <div key={p.id} className="card-soft p-5 space-y-4">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                            Simulated Claim #0{p.id}
                          </div>
                          <div className="text-base font-semibold font-display mt-0.5">
                            {p.title}
                          </div>
                        </div>
                        <span
                          className="hanko"
                          style={{ borderColor: 'var(--emerald)', color: 'var(--emerald)' }}
                        >
                          済 · DEMO OWNED
                        </span>
                      </div>
                      <div
                        className="grid grid-cols-2 gap-3 py-3 border-y text-xs mono"
                        style={{ borderColor: 'var(--line)' }}
                      >
                        <div>
                          <div style={{ color: 'var(--muted)' }}>Locked Bid</div>
                          <div className="font-semibold mt-0.5">{p.locked}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--muted)' }}>Entry Cost</div>
                          <div className="font-semibold mt-0.5">
                            {p.ask === '—' ? p.locked : p.ask}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => handleDemoAction({ ...p, fn: 'finalize', action: 'Simulate Finalize' })}
                        className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{ background: 'var(--accent-btn)', color: '#fff' }}
                      >
                        Simulate Finalize &amp; Sweep
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )
          ) : !walletAddress ? (
            <div className="card-soft p-7 text-center max-w-xl mx-auto space-y-4">
              <h1 className="text-xl font-semibold font-display">
                Connect wallet to view your Sepolia claims
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                Inspect ERC-721 BidPod claims owned by your address, list active bids before
                clearing, or finalize settled claims to sweep tokens and refunds.
              </p>
              <button
                onClick={onRequireWallet}
                className="min-h-[44px] px-6 py-2.5 rounded-full text-xs sm:text-sm font-semibold cursor-pointer"
                style={{ background: 'var(--accent-btn)', color: '#fff' }}
              >
                Connect Wallet
              </button>
            </div>
          ) : myClaims.length === 0 ? (
            <div className="card-soft p-7 max-w-2xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-lg font-semibold font-display">
                  No active claims for {shortAddr(walletAddress)}
                </h1>
                <span className="text-xs mono" style={{ color: 'var(--emerald)' }}>
                  0 pending settlement
                </span>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                This wallet does not currently hold any active or awaiting-claim ERC-721 BidPods on
                Sepolia. Browse the marketplace or switch to Demo mode to test ownership and
                settlement without gas.
              </p>
              <button
                onClick={() => {
                  setTab('market');
                  setMode('demo');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer"
                style={{ background: 'var(--accent-btn)', color: '#fff' }}
              >
                Explore Interactive Demo →
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {myClaims.map((c) => (
                <div key={c.tokenId} className="card-soft p-5 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                        Claim #{c.tokenId} · {shortAddr(c.pod)}
                      </div>
                      <div className="text-base font-semibold font-display mt-0.5">
                        BidPod-0{c.tokenId}
                      </div>
                    </div>
                    <span
                      className="hanko"
                      style={{
                        borderColor: c.state === 2 ? 'var(--amber)' : 'var(--accent)',
                        color: c.state === 2 ? 'var(--amber)' : 'var(--accent)',
                      }}
                    >
                      {c.state === 2 ? '待 · ACTION NEEDED' : c.listed ? '売 · LISTED' : '封 · OWNED'}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--ink-2)' }}>
                    {c.state === 2
                      ? 'This bid has exited CCA and is awaiting finalization. Call Finalize & Sweep to claim tokens and refunds.'
                      : c.listed
                      ? `Listed on marketplace at ${c.askEth}.`
                      : 'Active bid locked in clearing. You can list this claim for early liquidity.'}
                  </p>
                  <button
                    disabled={busyPodId === c.tokenId || wrongNetwork}
                    onClick={() =>
                      handleLiveWrite(c.tokenId, c.state === 2 ? 'finalize' : 'list', c.askPriceWei)
                    }
                    className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{ background: 'var(--accent-btn)', color: '#fff' }}
                  >
                    {c.state === 2 ? 'Finalize & Sweep' : 'List Claim (0.0005 ETH)'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: PROOF & CONTRACTS */}
      {tab === 'proofs' && (
        <div
          role="tabpanel"
          id="panel-proofs"
          aria-labelledby="tab-proofs"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <section className="lg:col-span-7 card-soft p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-base font-semibold font-display">
                  Sepolia Execution Proofs (Auction #1)
                </h1>
                <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                  End-to-end mid-auction trade and permissionless settlement on Ethereum Sepolia
                </p>
              </div>
              <span
                className="hanko"
                style={{ borderColor: 'var(--emerald)', color: 'var(--emerald)' }}
              >
                済 · SETTLED
              </span>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {VERIFIED_SEPOLIA_PROOFS.map((tx) => (
                <a
                  key={tx.hash}
                  href={`${ETHERSCAN_BASE}/tx/${tx.hash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[48px] py-3 flex items-center justify-between gap-3 text-xs mono transition-opacity hover:opacity-80"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="truncate">{tx.label}</span>
                  <span className="shrink-0" style={{ color: 'var(--emerald)' }}>
                    #{tx.block} ↗
                  </span>
                </a>
              ))}
            </div>
          </section>

          <aside className="lg:col-span-5 space-y-4">
            <div className="card-soft p-5 space-y-3">
              <h2 className="text-sm font-semibold font-display">Deployed Sepolia Contracts</h2>
              <div className="divide-y text-xs mono" style={{ borderColor: 'var(--line)' }}>
                {[
                  { name: 'CCABidRegistry', addr: CONTRACTS.registry },
                  { name: 'BidPodFactory', addr: CONTRACTS.factory },
                  { name: 'Uniswap CCA v2.1.0', addr: CONTRACTS.auction },
                  { name: 'Demo Token', addr: CONTRACTS.demoToken },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="py-1 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <span style={{ color: 'var(--muted)' }}>{item.name}</span>
                    <a
                      href={`${ETHERSCAN_BASE}/address/${item.addr}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Inspect ${item.name} contract ${shortAddr(item.addr)} on Sepolia Etherscan`}
                      className="min-h-[44px] inline-flex items-center underline"
                      style={{ color: 'var(--ink)' }}
                    >
                      {shortAddr(item.addr)} ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>

            {historicalPods.length > 0 && (
              <div className="card-soft p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold font-display">Settled BidPods Archive</h2>
                  <span className="text-xs mono" style={{ color: 'var(--emerald)' }}>
                    Settled on Sepolia
                  </span>
                </div>
                <div className="divide-y text-xs mono" style={{ borderColor: 'var(--line)' }}>
                  {historicalPods.map((c) => (
                    <div
                      key={c.tokenId}
                      className="py-2 flex items-center justify-between gap-2"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      <div>
                        <div className="font-semibold">BidPod-0{c.tokenId}</div>
                        <div style={{ color: 'var(--muted)' }}>{c.stateLabel}</div>
                      </div>
                      <a
                        href={`${ETHERSCAN_BASE}/address/${c.pod}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Inspect settled BidPod-0${c.tokenId} contract ${shortAddr(c.pod)} on Sepolia Etherscan`}
                        className="min-h-[44px] inline-flex items-center underline"
                        style={{ color: 'var(--emerald)' }}
                      >
                        {shortAddr(c.pod)} ↗
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* TAB 4: HOW IT WORKS */}
      {tab === 'how-it-works' && (
        <div
          role="tabpanel"
          id="panel-how-it-works"
          aria-labelledby="tab-how-it-works"
          className="space-y-5"
        >
          <section className="card-soft p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-base font-semibold font-display">
                  CCA Claim Lifecycle Simulator
                </h1>
                <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                  Scrub through the four stages of a wrapped BidPod claim (snapshot replay)
                </p>
              </div>
              <span
                className="text-xs mono font-semibold px-3 py-1 rounded-full"
                style={{
                  background: scrubber === 3 ? 'var(--amber-soft)' : 'var(--accent-soft)',
                  color: scrubber === 3 ? 'var(--amber)' : 'var(--accent)',
                }}
              >
                {phaseMeta.pill}
              </span>
            </div>

            <input
              id="demo-lifecycle-slider"
              type="range"
              min={0}
              max={3}
              value={scrubber}
              aria-label="Simulate CCA auction lifecycle phase"
              aria-valuetext={phaseMeta.pill}
              onChange={(e) => setScrubber(Number(e.target.value))}
              className="w-full accent-[#F03852] cursor-pointer"
            />

            <div
              className="grid grid-cols-3 gap-4 pt-2 border-t text-xs mono"
              style={{ borderColor: 'var(--line)' }}
            >
              <div>
                <div style={{ color: 'var(--muted)' }}>Phase</div>
                <div className="text-sm font-semibold mt-0.5">{phaseMeta.phase}</div>
              </div>
              <div>
                <div style={{ color: 'var(--muted)' }}>Clearing Price</div>
                <div className="text-sm font-semibold mt-0.5">{phaseMeta.price}</div>
              </div>
              <div>
                <div style={{ color: 'var(--muted)' }}>Snapshot Block (Replay)</div>
                <div className="text-sm font-semibold mt-0.5">{phaseMeta.blk}</div>
              </div>
            </div>
          </section>

          <section className="card-soft p-5 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-5">
            <div className="space-y-1 text-center sm:text-left">
              <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                Deterministic Agent Pipeline (Uniswap-Only)
              </div>
              <div className="text-sm font-medium">{PIPE_CAPTIONS[pipeIdx]}</div>
            </div>
            <div className="flex items-center gap-4">
              {[
                {
                  label: 'Monitoring',
                  svg: (
                    <svg width="34" height="34" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                      <circle
                        cx="24"
                        cy="24"
                        r="14"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeDasharray="4 4"
                      />
                      <g className="orbit-anim">
                        <circle cx="24" cy="10" r="2.8" fill="var(--accent)" />
                      </g>
                    </svg>
                  ),
                },
                {
                  label: 'Cap Check',
                  svg: (
                    <svg width="36" height="36" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                      <polygon
                        points="24,8 38,16 38,32 24,40 10,32 10,16"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                      <path
                        d="M24 8v16m0 0l14-8m-14 8L10 16m14 8v16"
                        stroke="currentColor"
                        strokeWidth="1.1"
                        strokeDasharray="3 3"
                      />
                    </svg>
                  ),
                },
                {
                  label: 'Settling',
                  svg: (
                    <svg width="34" height="34" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                      <circle cx="19" cy="24" r="9" stroke="currentColor" strokeWidth="1.3" />
                      <circle cx="29" cy="24" r="9" stroke="currentColor" strokeWidth="1.3" />
                    </svg>
                  ),
                },
              ].map((step, i) => {
                const active = pipeIdx === i;
                return (
                  <button
                    key={step.label}
                    aria-pressed={active}
                    onClick={() => setPipeIdx(i)}
                    className="min-w-[56px] min-h-[56px] pipeline-node flex flex-col items-center justify-center gap-1 cursor-pointer"
                    style={{
                      opacity: active ? 1 : 0.38,
                      transform: active ? 'scale(1.06)' : 'scale(1)',
                      color: active ? 'var(--emerald)' : 'var(--ink)',
                    }}
                  >
                    {step.svg}
                    <span className="text-[11px] mono">{step.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card-soft p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold font-display">
                  Buyer Agent Local Budget Cap (0.0005 ETH)
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                  Preview local pre-sign budget enforcement (no on-chain transaction)
                </p>
              </div>
              <span
                className="hanko"
                style={{
                  borderColor: policyAllow ? 'var(--emerald)' : 'var(--accent)',
                  color: policyAllow ? 'var(--emerald)' : 'var(--accent)',
                }}
              >
                {policyAllow ? '許 · IN CAP' : '拒 · SKIPPED'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2.5 text-xs mono">
              <button
                aria-pressed={policyAllow}
                onClick={() => {
                  setPolicyAllow(true);
                  pushReceipt({
                    token: '#01',
                    action: 'buyBidClaim (local check)',
                    amount: '0.0004 ETH',
                    status: 'Simulated Pass',
                    source: 'LOCAL POLICY',
                    ok: true,
                    isSimulated: true,
                    txHash: null,
                  });
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl cursor-pointer"
                style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
              >
                Simulate 0.0004 ETH → Allow
              </button>
              <button
                aria-pressed={!policyAllow}
                onClick={() => {
                  setPolicyAllow(false);
                  pushReceipt({
                    token: '#02',
                    action: 'buyBidClaim (over cap)',
                    amount: '0.0012 ETH',
                    status: 'Blocked Locally',
                    source: 'LOCAL POLICY',
                    ok: false,
                    isSimulated: true,
                    txHash: null,
                  });
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl cursor-pointer"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                Simulate 0.0012 ETH → Skip
              </button>
            </div>

            <div
              className="p-3.5 rounded-xl text-xs mono leading-relaxed"
              style={{
                background: 'var(--bg-elev)',
                color: policyAllow ? 'var(--emerald)' : 'var(--accent)',
              }}
            >
              {policyAllow
                ? 'LOCAL SIMULATION PASS · Ask 0.0004 ETH is within the 0.0005 ETH plain-EOA buyer cap. Eligible to sign buyBidClaim().'
                : 'LOCAL SIMULATION BLOCKED · Ask 0.0012 ETH exceeds 0.0005 ETH local cap. Buyer Agent skips listing without signing any transaction.'}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
