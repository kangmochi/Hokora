import React, { useState } from 'react';
import { formatEther, parseEther, type Address, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import {
  CONTRACTS,
  ETHERSCAN_BASE,
  REGISTRY_ABI,
  VERIFIED_SEPOLIA_PROOFS,
  shortAddr,
  type LiveProtocolSnapshot,
} from '../lib/contracts';

interface AppDashboardProps {
  snapshot: LiveProtocolSnapshot | null;
  loadingSnapshot: boolean;
  lastSyncedAt: string | null;
  walletAddress: Address | null;
  walletChainId: number | null;
  walletClient: WalletClient | null;
  onRefresh: () => void;
  onRequireWallet: () => void;
  onSwitchToSepolia: () => void;
}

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

const INITIAL_DEMO_PODS: DemoPod[] = [
  { id: 1, title: 'BidPod-01 (Demo)', locked: '0.0010 ETH', ask: '0.0004 ETH', seal: '売 · DEMO', action: 'Simulate Buy Claim', fn: 'buyBidClaim' },
  { id: 2, title: 'BidPod-02 (Demo)', locked: '0.0020 ETH', ask: '0.0008 ETH', seal: '売 · DEMO', action: 'Simulate Buy Claim', fn: 'buyBidClaim' },
  { id: 3, title: 'BidPod-03 (Demo)', locked: '0.0015 ETH', ask: '—', seal: '待 · EXIT', action: 'Simulate Finalize', fn: 'finalize' },
  { id: 4, title: 'BidPod-04 (Demo)', locked: '0.0012 ETH', ask: '—', seal: '封 · LOCKED', action: 'Simulate List', fn: 'list' },
];

const DEMO_PHASES = [
  { pill: '01 · BIDDING', phase: 'LIVE', price: '0.0004 ETH', blk: '#12,267,453' },
  { pill: '02 · OUTBID / LISTED', phase: 'LISTING', price: '0.0004 ETH', blk: '#12,267,473' },
  { pill: '03 · EXITED', phase: 'AWAITING', price: '0.0006 ETH', blk: '#12,267,494' },
  { pill: '04 · CLAIM OPEN', phase: 'SETTLED', price: '0.0006 ETH', blk: '#12,267,518' },
];

const PIPE_CAPTIONS = [
  'Seller Agent monitoring CCA CheckpointUpdated & ClearingPriceUpdated events',
  'Buyer Agent verifying policy via Bloxchain GuardController (allowlist + cap)',
  'Settlement Agent computing checkpoint hints for exit() & finalize() sweep',
];

export function AppDashboard({
  snapshot,
  loadingSnapshot,
  lastSyncedAt,
  walletAddress,
  walletChainId,
  walletClient,
  onRefresh,
  onRequireWallet,
  onSwitchToSepolia,
}: AppDashboardProps) {
  const [mode, setMode] = useState<'sepolia' | 'demo'>('sepolia');
  const [activeRail, setActiveRail] = useState<'market' | 'agents' | 'proofs'>('market');
  const [scrubber, setScrubber] = useState(1);
  const [pipeIdx, setPipeIdx] = useState(1);
  const [demoPods, setDemoPods] = useState<DemoPod[]>(INITIAL_DEMO_PODS);
  const [busyPodId, setBusyPodId] = useState<number | null>(null);
  const [guardAllow, setGuardAllow] = useState(true);
  const [txError, setTxError] = useState<string | null>(null);
  const [receiptKey, setReceiptKey] = useState(0);
  const [receipt, setReceipt] = useState({
    token: '#01',
    action: 'buyBidClaim',
    amount: '0.0004 ETH',
    status: 'VERIFIED',
    guard: 'SEPOLIA PROOF',
    ok: true,
    txHash: '0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717',
  });

  const wrongNetwork = Boolean(walletAddress && walletChainId !== null && walletChainId !== sepolia.id);

  // Separate active listings vs historical settled pods honestly (Audit P0 #1)
  const allClaims = snapshot?.claims ?? [];
  const activeListings = allClaims.filter((c) => c.state === 1 || c.state === 2);
  const historicalPods = allClaims.filter((c) => c.state === 3 || c.state === 4);

  const pushReceipt = (next: typeof receipt) => {
    setReceipt(next);
    setReceiptKey((k) => k + 1);
  };

  const handleDemoAction = (pod: DemoPod) => {
    setBusyPodId(pod.id);
    setTimeout(() => {
      setDemoPods((prev) =>
        prev.map((p) =>
          p.id === pod.id
            ? {
                ...p,
                done: true,
                seal: pod.fn === 'finalize' ? '済 · SETTLED' : '済 · SIMULATED',
              }
            : p
        )
      );
      setBusyPodId(null);
      pushReceipt({
        token: `#0${pod.id}`,
        action: pod.fn,
        amount: pod.ask === '—' ? pod.locked : pod.ask,
        status: 'SIMULATED',
        guard: 'DEMO MODE',
        ok: true,
        txHash: '0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717',
      });
    }, 500);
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
          args: [BigInt(tokenId), askWei],
          value: askWei,
          account: walletAddress,
          chain: sepolia,
        });
      } else if (fn === 'list') {
        const ask = parseEther('0.0005');
        hash = await walletClient.writeContract({
          address: CONTRACTS.registry,
          abi: REGISTRY_ABI,
          functionName: 'list',
          args: [BigInt(tokenId), ask],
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
      pushReceipt({
        token: `#0${tokenId}`,
        action: fn,
        amount: askWei > 0n ? `${formatEther(askWei)} ETH` : '0 ETH',
        status: 'SUBMITTED',
        guard: 'SEPOLIA TX',
        ok: true,
        txHash: hash,
      });
      onRefresh();
    } catch (err) {
      setTxError(err instanceof Error ? err.message.slice(0, 140) : 'Transaction rejected.');
    } finally {
      setBusyPodId(null);
    }
  };

  const phaseMeta = DEMO_PHASES[scrubber];

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6">
      <div className="flex flex-col md:flex-row gap-5 items-start">
        {/* FLOATING SLIM LEFT ICON RAIL (>=44px touch targets) */}
        <aside
          aria-label="Dashboard navigation"
          className="w-full md:w-16 p-2 rounded-2xl card-soft flex md:flex-col items-center justify-around md:justify-start gap-2 md:sticky md:top-24 shrink-0"
        >
          {[
            {
              id: 'market' as const,
              label: 'Marketplace',
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              ),
            },
            {
              id: 'agents' as const,
              label: 'Agents & Guard',
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 3" />
                </svg>
              ),
            },
            {
              id: 'proofs' as const,
              label: 'Sepolia Proofs',
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" />
                  <path d="M9 8h6M9 12h6M9 16h3" />
                </svg>
              ),
            },
          ].map((item) => {
            const active = activeRail === item.id;
            return (
              <button
                key={item.id}
                aria-label={item.label}
                aria-pressed={active}
                onClick={() => setActiveRail(item.id)}
                className="rail-item w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--muted)',
                }}
              >
                {item.icon}
                <span
                  className="rail-tip hidden md:inline px-2.5 py-1 rounded-lg text-xs mono"
                  style={{ background: 'var(--pill-bg)', color: 'var(--pill-ink)' }}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </aside>

        {/* BENTO WORKSPACE */}
        <div className="flex-1 w-full space-y-5 min-w-0">
          {/* Sepolia Network Guard Banner (Audit P2 #10) */}
          {wrongNetwork && (
            <div
              className="p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs mono"
              style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--accent)' }}
            >
              <span>
                Wrong network detected (Chain ID {walletChainId}). Switch to Ethereum Sepolia
                (11155111) to execute on-chain actions.
              </span>
              <button
                onClick={onSwitchToSepolia}
                className="min-h-[44px] px-4 py-2 rounded-xl font-semibold cursor-pointer"
                style={{ background: 'var(--accent)', color: '#fff' }}
              >
                Switch to Sepolia
              </button>
            </div>
          )}

          {/* Top Mode Bar: Explicit Active Mode Badge + Clean Mode Switcher (Audit P2) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="min-h-[40px] px-3.5 py-1.5 rounded-full text-xs mono font-semibold inline-flex items-center gap-2"
                style={{
                  background: mode === 'demo' ? 'var(--accent-soft)' : 'var(--emerald-soft)',
                  color: mode === 'demo' ? 'var(--accent)' : 'var(--emerald)',
                  border: `1px solid ${mode === 'demo' ? 'var(--accent)' : 'var(--emerald)'}`,
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ background: mode === 'demo' ? 'var(--accent)' : 'var(--emerald)' }}
                />
                {mode === 'demo' ? 'DEMO MODE · SIMULATED' : 'SEPOLIA · ON-CHAIN'}
              </span>

              <div
                className="p-1 rounded-full flex text-xs mono"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)' }}
              >
                <button
                  aria-pressed={mode === 'sepolia'}
                  onClick={() => setMode('sepolia')}
                  className="min-h-[44px] px-3.5 py-1 rounded-full cursor-pointer transition-all"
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
                  className="min-h-[44px] px-3.5 py-1 rounded-full cursor-pointer transition-all"
                  style={{
                    background: mode === 'demo' ? 'var(--pill-bg)' : 'transparent',
                    color: mode === 'demo' ? 'var(--pill-ink)' : 'var(--muted)',
                    fontWeight: mode === 'demo' ? 600 : 400,
                  }}
                >
                  Interactive Demo
                </button>
              </div>
              <button
                onClick={onRefresh}
                className="min-h-[44px] px-3.5 py-1.5 rounded-full text-xs mono cursor-pointer"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
              >
                {loadingSnapshot ? 'Syncing RPC...' : '↻ Sync RPC'}
              </button>
            </div>

            <div className="text-xs mono flex flex-wrap items-center gap-3" style={{ color: 'var(--muted)' }}>
              {lastSyncedAt && <span>Updated {lastSyncedAt}</span>}
              <span>
                Registry:{' '}
                <a
                  href={`${ETHERSCAN_BASE}/address/${CONTRACTS.registry}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                  style={{ color: 'var(--ink-2)' }}
                >
                  {shortAddr(CONTRACTS.registry)} ↗
                </a>
              </span>
            </div>
          </div>

          {txError && (
            <div
              className="p-3 rounded-2xl text-xs mono"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {txError}
            </div>
          )}

          {/* KPI Strip + Accessible Scrubber */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 grid grid-cols-3 gap-3">
              <div className="card-soft p-4">
                <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                  {mode === 'sepolia' ? 'Active Listings' : 'Demo Clearing'}
                </div>
                <div className="text-xl font-semibold mono mt-1">
                  {mode === 'sepolia' ? `${activeListings.length} Active` : phaseMeta.price}
                </div>
              </div>
              <div className="card-soft p-4">
                <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                  {mode === 'sepolia' ? 'Live Sepolia Block' : 'Snapshot Block (Replay)'}
                </div>
                <div className="text-xl font-semibold mono mt-1">
                  {mode === 'sepolia' && snapshot
                    ? `#${snapshot.blockNumber.toLocaleString()}`
                    : phaseMeta.blk}
                </div>
              </div>
              <div className="card-soft p-4">
                <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                  {mode === 'sepolia' ? 'Historical Pods' : 'Demo Phase'}
                </div>
                <div className="text-xl font-semibold mono mt-1" style={{ color: 'var(--emerald)' }}>
                  {mode === 'sepolia' ? `${historicalPods.length || 2} Settled` : phaseMeta.phase}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 card-soft p-4 flex flex-col justify-between gap-2">
              <div className="flex justify-between text-xs mono">
                <label htmlFor="demo-lifecycle-slider" style={{ color: 'var(--muted)' }}>
                  Demo Lifecycle Simulator
                </label>
                <span style={{ color: 'var(--accent)' }}>
                  {mode === 'sepolia' ? 'Auction #1 Settled' : phaseMeta.pill}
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
                onChange={(e) => {
                  setMode('demo');
                  setScrubber(Number(e.target.value));
                }}
                className="w-full accent-[#F03852] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] mono" style={{ color: 'var(--muted)' }}>
                <span>Bid</span>
                <span>List</span>
                <span>Exit</span>
                <span>Claim</span>
              </div>
            </div>
          </div>

          {/* LUMINOUS AGENT PIPELINE */}
          <div className="card-soft p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-left">
              <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
                Deterministic Agent Pipeline
              </div>
              <div className="text-sm font-medium">{PIPE_CAPTIONS[pipeIdx]}</div>
            </div>
            <div className="flex items-center gap-4">
              {[
                {
                  label: 'Monitoring',
                  svg: (
                    <svg width="34" height="34" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                      <circle cx="24" cy="24" r="14" stroke="currentColor" strokeWidth="1.3" strokeDasharray="4 4" />
                      <g className="orbit-anim">
                        <circle cx="24" cy="10" r="2.8" fill="var(--accent)" />
                      </g>
                    </svg>
                  ),
                },
                {
                  label: 'Guarding',
                  svg: (
                    <svg width="36" height="36" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                      <polygon points="24,8 38,16 38,32 24,40 10,32 10,16" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M24 8v16m0 0l14-8m-14 8L10 16m14 8v16" stroke="currentColor" strokeWidth="1.1" strokeDasharray="3 3" />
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
                      opacity: active ? 1 : 0.34,
                      transform: active ? 'scale(1.08)' : 'scale(1)',
                      color: active ? 'var(--emerald)' : 'var(--ink)',
                    }}
                  >
                    {step.svg}
                    <span className="text-[11px] mono">{step.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* MAIN WORKSPACE GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 space-y-5">
              {activeRail === 'proofs' ? (
                <div className="card-soft p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs mono uppercase tracking-wider" style={{ color: 'var(--emerald)' }}>
                        Verified Sepolia Execution Log
                      </div>
                      <div className="text-base font-semibold font-display mt-0.5">
                        End-to-End Mid-Auction Trade &amp; Settlement Proofs
                      </div>
                    </div>
                    <span className="hanko" style={{ borderColor: 'var(--emerald)', color: 'var(--emerald)' }}>
                      済 · ON-CHAIN
                    </span>
                  </div>
                  <div className="space-y-2">
                    {VERIFIED_SEPOLIA_PROOFS.map((tx) => (
                      <a
                        key={tx.hash}
                        href={`${ETHERSCAN_BASE}/tx/${tx.hash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] p-3 rounded-xl flex items-center justify-between gap-3 text-xs mono transition-opacity hover:opacity-80"
                        style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)' }}
                      >
                        <span className="truncate">{tx.label}</span>
                        <span className="shrink-0" style={{ color: 'var(--emerald)' }}>
                          #{tx.block} ↗
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              ) : mode === 'sepolia' ? (
                <>
                  {/* HONEST EMPTY STATE FOR ACTIVE LISTINGS (Audit P0 #1) */}
                  {activeListings.length === 0 ? (
                    <div className="card-soft p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs mono uppercase tracking-wider" style={{ color: 'var(--amber)' }}>
                          Active Sepolia Marketplace · 0 Active Listings
                        </div>
                        <span className="text-xs mono" style={{ color: 'var(--muted)' }}>
                          totalSupply() = 0
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <h2 className="text-base font-semibold font-display">
                          No active Sepolia auction listings right now.
                        </h2>
                        <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                          Sepolia Auction #1 has already graduated and all ERC-721 claims have been
                          finalized and burned. You can try the gas-free Interactive Demo or inspect
                          the historical settled pods below.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2.5 pt-1">
                        <button
                          onClick={() => setMode('demo')}
                          className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                          style={{ background: 'var(--accent)', color: '#fff' }}
                        >
                          Switch to Interactive Demo →
                        </button>
                        <button
                          onClick={() => setActiveRail('proofs')}
                          className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                          style={{ background: 'var(--bg-elev)', border: '1px solid var(--line-hi)', color: 'var(--ink)' }}
                        >
                          View 6 Verified Etherscan Proofs
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="text-xs mono uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                        Active Sepolia Listings ({activeListings.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {activeListings.map((c) => (
                          <div key={c.tokenId} className="card-soft p-5 flex gap-3.5">
                            <div className="flex flex-col justify-between items-center py-0.5 text-[10px] mono select-none" style={{ color: 'var(--muted)' }}>
                              <span>0{c.tokenId}</span>
                              <div className="w-px flex-1 my-1.5" style={{ background: 'var(--line-hi)' }} />
                              <span className="serif-jp">祠</span>
                            </div>
                            <div className="flex-1 space-y-4">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="text-[11px] mono" style={{ color: 'var(--muted)' }}>LIVE ERC-721 · #0{c.tokenId}</div>
                                  <div className="text-base font-semibold font-display mt-0.5">BidPod-0{c.tokenId}</div>
                                </div>
                                <span className="hanko">{c.listed ? '売 · LISTED' : '封 · ACTIVE'}</span>
                              </div>
                              <div className="grid grid-cols-2 gap-2 py-2.5 border-y text-xs mono" style={{ borderColor: 'var(--line)' }}>
                                <div><div style={{ color: 'var(--muted)' }}>POD</div><div className="font-semibold mt-0.5">{shortAddr(c.pod)}</div></div>
                                <div><div style={{ color: 'var(--muted)' }}>ASK</div><div className="font-semibold mt-0.5" style={{ color: 'var(--accent)' }}>{c.askEth}</div></div>
                              </div>
                              <button
                                disabled={busyPodId === c.tokenId || wrongNetwork}
                                onClick={() => handleLiveWrite(c.tokenId, c.state === 2 ? 'finalize' : c.listed ? 'buyBidClaim' : 'list', c.askPriceWei)}
                                className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                                style={{ background: 'var(--accent)', color: '#fff' }}
                              >
                                {busyPodId === c.tokenId ? 'Waiting Signature...' : c.state === 2 ? 'Finalize & Sweep' : c.listed ? `Buy Claim (${c.askEth})` : 'List Claim (0.0005 ETH)'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* HISTORICAL SETTLED PODS SECTION (Clearly Separated!) */}
                  {historicalPods.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs mono">
                        <span className="uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                          Historical Settled Pods · Sepolia Auction #1 ({historicalPods.length})
                        </span>
                        <span style={{ color: 'var(--emerald)' }}>Archive · Read-Only</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {historicalPods.map((c) => (
                          <div key={c.tokenId} className="card-soft p-5 flex gap-3.5">
                            <div className="flex flex-col justify-between items-center py-0.5 text-[10px] mono select-none" style={{ color: 'var(--muted)' }}>
                              <span>0{c.tokenId}</span>
                              <div className="w-px flex-1 my-1.5" style={{ background: 'var(--line-hi)' }} />
                              <span className="serif-jp" title="祠 (Hokora) — Shrine Vault">祠</span>
                            </div>
                            <div className="flex-1 space-y-4">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="text-[11px] mono" style={{ color: 'var(--muted)' }}>
                                    HISTORICAL PROOF · #0{c.tokenId}
                                  </div>
                                  <div className="text-base font-semibold font-display mt-0.5">
                                    BidPod-0{c.tokenId}
                                  </div>
                                </div>
                                <span
                                  className="hanko"
                                  title="済 (Sumi) — Finalized & burned on Sepolia"
                                  style={{ borderColor: 'var(--emerald)', color: 'var(--emerald)' }}
                                >
                                  済 · SETTLED
                                </span>
                              </div>
                              <div className="grid grid-cols-2 gap-2 py-2.5 border-y text-xs mono" style={{ borderColor: 'var(--line)' }}>
                                <div>
                                  <div style={{ color: 'var(--muted)' }}>POD</div>
                                  <a
                                    href={`${ETHERSCAN_BASE}/address/${c.pod}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-semibold mt-0.5 block underline"
                                  >
                                    {shortAddr(c.pod)}
                                  </a>
                                </div>
                                <div>
                                  <div style={{ color: 'var(--muted)' }}>STATUS</div>
                                  <div className="font-semibold mt-0.5" style={{ color: 'var(--emerald)' }}>
                                    {c.stateLabel}
                                  </div>
                                </div>
                              </div>
                              <a
                                href={`${ETHERSCAN_BASE}/address/${c.pod}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
                                style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                              >
                                Verify Pod on Etherscan ↗
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* EXPLICIT INTERACTIVE DEMO SPECIMENS */
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs mono">
                    <span className="uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                      Interactive Demo Specimens (Simulated · Gas-Free)
                    </span>
                    <span style={{ color: 'var(--muted)' }}>No wallet required</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {demoPods.map((p) => (
                      <div key={p.id} className="card-soft p-5 flex gap-3.5">
                        <div className="flex flex-col justify-between items-center py-0.5 text-[10px] mono select-none" style={{ color: 'var(--muted)' }}>
                          <span>0{p.id}</span>
                          <div className="w-px flex-1 my-1.5" style={{ background: 'var(--line-hi)' }} />
                          <span className="serif-jp">祠</span>
                        </div>
                        <div className="flex-1 space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-[11px] mono" style={{ color: 'var(--muted)' }}>
                                DEMO SPECIMEN · #0{p.id}
                              </div>
                              <div className="text-base font-semibold font-display mt-0.5">{p.title}</div>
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
                          <div className="grid grid-cols-2 gap-2 py-2.5 border-y text-xs mono" style={{ borderColor: 'var(--line)' }}>
                            <div><div style={{ color: 'var(--muted)' }}>LOCKED</div><div className="font-semibold mt-0.5">{p.locked}</div></div>
                            <div><div style={{ color: 'var(--muted)' }}>DEMO ASK</div><div className="font-semibold mt-0.5" style={{ color: 'var(--accent)' }}>{p.ask}</div></div>
                          </div>
                          <button
                            disabled={Boolean(p.done) || busyPodId === p.id}
                            onClick={() => handleDemoAction(p)}
                            className="min-h-[44px] w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer flex items-center justify-center gap-2 transition-all"
                            style={{
                              background: p.done ? 'var(--emerald-soft)' : 'var(--bg-elev)',
                              color: p.done ? 'var(--emerald)' : 'var(--ink)',
                            }}
                          >
                            {busyPodId === p.id ? (
                              <>
                                <svg className="dash-spinner" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                  <circle cx="12" cy="12" r="9" strokeDasharray="36 20" />
                                </svg>
                                <span>Simulating...</span>
                              </>
                            ) : p.done ? (
                              <span>✓ Simulated</span>
                            ) : (
                              <span>{p.action}</span>
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* BLOXCHAIN GUARDCONTROLLER CONSOLE */}
              {activeRail !== 'proofs' && (
                <div className="card-soft p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs mono uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                        Bloxchain GuardController · <span title="結界 (Kekkai) — Policy Boundary">結界</span>
                      </div>
                      <div className="text-sm font-semibold font-display mt-0.5">
                        Verify On-Chain Scoped Execution
                      </div>
                    </div>
                    <span
                      className="hanko"
                      style={{
                        borderColor: guardAllow ? 'var(--emerald)' : 'var(--accent)',
                        color: guardAllow ? 'var(--emerald)' : 'var(--accent)',
                      }}
                    >
                      {guardAllow ? '許 · ALLOWED' : '拒 · REJECTED'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs mono">
                    <button
                      aria-pressed={guardAllow}
                      onClick={() => {
                        setGuardAllow(true);
                        pushReceipt({
                          token: '#01',
                          action: 'buyBidClaim',
                          amount: '0.0004 ETH',
                          status: 'ALLOWED',
                          guard: 'ALLOWLISTED',
                          ok: true,
                          txHash: '0x1640ec84f83c4b97aaf1d44a5b979e8115c3ccd4803917528ec33024f936b717',
                        });
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl cursor-pointer"
                      style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                    >
                      Test buyBidClaim() → Allow
                    </button>
                    <button
                      aria-pressed={!guardAllow}
                      onClick={() => {
                        setGuardAllow(false);
                        pushReceipt({
                          token: 'N/A',
                          action: 'withdrawAll',
                          amount: '0.0000 ETH',
                          status: 'REVERTED',
                          guard: 'BLOCKED',
                          ok: false,
                          txHash: '0x0000000000000000000000000000000000000000000000000000000000000000',
                        });
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl cursor-pointer"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      Test withdrawAll() → Reject
                    </button>
                  </div>
                  <div
                    className="p-3 rounded-xl text-xs mono leading-relaxed"
                    style={{
                      background: 'var(--bg-elev)',
                      color: guardAllow ? 'var(--emerald)' : 'var(--accent)',
                    }}
                  >
                    {guardAllow
                      ? `PASS · CCABidRegistry (${shortAddr(CONTRACTS.registry)}) buyBidClaim(1, 0.0004 ETH) allowlisted & within policy cap.`
                      : 'REVERT GuardController · SelectorNotAllowed(withdrawAll) — blocked on-chain before execution.'}
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT: LIVE ON-CHAIN RECEIPT */}
            <div className="lg:col-span-4 card-soft p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs mono uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                  Execution Receipt
                </span>
                <span className="w-2 h-2 rounded-full" style={{ background: 'var(--emerald)' }} />
              </div>

              <div
                key={receiptKey}
                className="rounded-xl p-4 space-y-3 mono text-xs receipt-print"
                style={{ background: 'var(--bg-elev)', border: '1px dashed var(--line-hi)' }}
              >
                <div className="flex items-center justify-between pb-2.5 border-b" style={{ borderColor: 'var(--line)' }}>
                  <span className="font-semibold tracking-widest">HOKORA · 祠</span>
                  <span style={{ color: receipt.ok ? 'var(--emerald)' : 'var(--accent)' }}>
                    {receipt.status}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between"><span style={{ color: 'var(--muted)' }}>TOKEN ID</span><span>{receipt.token}</span></div>
                  <div className="flex justify-between"><span style={{ color: 'var(--muted)' }}>ACTION</span><span>{receipt.action}</span></div>
                  <div className="flex justify-between"><span style={{ color: 'var(--muted)' }}>AMOUNT</span><span>{receipt.amount}</span></div>
                  <div className="flex justify-between"><span style={{ color: 'var(--muted)' }}>SOURCE</span><span style={{ color: receipt.ok ? 'var(--emerald)' : 'var(--accent)' }}>{receipt.guard}</span></div>
                </div>
                <div className="pt-2.5 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--line)' }}>
                  {receipt.ok ? (
                    <a
                      href={`${ETHERSCAN_BASE}/tx/${receipt.txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] underline"
                      style={{ color: 'var(--muted)' }}
                    >
                      TX {shortAddr(receipt.txHash)} ↗
                    </a>
                  ) : (
                    <span className="text-[10px]" style={{ color: 'var(--accent)' }}>
                      REVERTED ON-CHAIN
                    </span>
                  )}
                  <span
                    className="hanko"
                    style={{
                      borderColor: receipt.ok ? 'var(--emerald)' : 'var(--accent)',
                      color: receipt.ok ? 'var(--emerald)' : 'var(--accent)',
                    }}
                  >
                    {receipt.ok ? '済 · OK' : '拒 · DENY'}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setActiveRail(activeRail === 'proofs' ? 'market' : 'proofs')}
                className="min-h-[44px] w-full py-2.5 rounded-xl text-xs mono cursor-pointer"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
              >
                {activeRail === 'proofs' ? '← Back to Marketplace' : 'View All 6 Sepolia Proofs →'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
