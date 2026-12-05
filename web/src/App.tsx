import React, { useCallback, useEffect, useState } from 'react';
import type { Address, EIP1193Provider, WalletClient } from 'viem';
import {
  fetchProtocolSnapshot,
  shortAddr,
  type LiveProtocolSnapshot,
} from './lib/contracts';
import {
  connectEvmProvider,
  listenEip6963,
  type DiscoveredProvider,
} from './lib/wallet';
import { HokoraMark } from './components/Icons';
import { LandingPage } from './components/LandingPage';
import { AppDashboard } from './components/AppDashboard';
import { WalletModal } from './components/WalletModal';

type RouteView = 'landing' | 'app' | 'not-found';

// QA Low #8: Strict route matching so unknown routes show Not Found instead of unrelated content
function readRoute(): RouteView {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return 'landing';
  if (path === '/app') return 'app';
  return 'not-found';
}

export function App() {
  const [route, setRoute] = useState<RouteView>(readRoute);
  const [theme, setTheme] = useState<'night' | 'day'>(() => {
    try {
      const saved = window.localStorage.getItem('hokora:theme');
      if (saved === 'day' || saved === 'night') return saved;
    } catch {
      // ignore storage errors
    }
    return 'night';
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('hokora:theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);
  const [snapshot, setSnapshot] = useState<LiveProtocolSnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Wallet state (EIP-6963 + injected fallback + Sepolia network guard)
  const [discovered, setDiscovered] = useState<DiscoveredProvider[]>([]);
  const [activeProvider, setActiveProvider] = useState<EIP1193Provider | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletAddress, setWalletAddress] = useState<Address | null>(null);
  const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const [walletName, setWalletName] = useState<string>('');
  const [walletClient, setWalletClient] = useState<WalletClient | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);

  const navigate = useCallback((next: 'landing' | 'app') => {
    setRoute(next);
    const targetPath = next === 'app' ? '/app' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (route === 'not-found') {
      document.title = '404 · Page Not Found — HOKORA';
    } else if (route === 'app') {
      document.title = 'HOKORA App — Sepolia BidPod Marketplace';
    } else {
      document.title = 'HOKORA — Trade Locked Uniswap CCA Bids Before Clearing';
    }
  }, [route]);

  useEffect(() => {
    return listenEip6963((detail) => {
      setDiscovered((prev) =>
        prev.some((p) => p.info.uuid === detail.info.uuid) ? prev : [...prev, detail]
      );
    });
  }, []);

  // QA Medium #2: Surface RPC failures explicitly and clear on recovery
  const refreshChain = useCallback(async () => {
    try {
      setLoadingSnapshot(true);
      const data = await fetchProtocolSnapshot();
      setSnapshot(data);
      setRpcError(null);
      setLastSyncedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    } catch (err) {
      setRpcError(err instanceof Error ? err.message : 'Failed to reach Sepolia RPC');
    } finally {
      setLoadingSnapshot(false);
    }
  }, []);

  useEffect(() => {
    refreshChain();
  }, [refreshChain]);

  const handleSelectWallet = async (walletId: string, discoveredProvider?: DiscoveredProvider) => {
    setWalletError(null);
    setConnectingId(walletId);
    try {
      const injected = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
      const provider = discoveredProvider?.provider ?? injected;
      if (!provider) {
        setWalletError(
          `No browser extension detected for ${walletId}. Install an EVM wallet (MetaMask, Rabby, Coinbase, Phantom, OKX, or Rainbow) and retry.`
        );
        return;
      }
      const res = await connectEvmProvider(provider);
      setActiveProvider(provider);
      setWalletAddress(res.address);
      setWalletChainId(res.chainId);
      setWalletClient(res.walletClient);
      setWalletName(discoveredProvider?.info.name ?? walletId);
      setWalletOpen(false);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection rejected.');
    } finally {
      setConnectingId(null);
    }
  };

  const handleSwitchToSepolia = async () => {
    if (!activeProvider) return;
    try {
      await activeProvider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0xaa36a7' }],
      });
      const chainHex = (await activeProvider.request({ method: 'eth_chainId' })) as string;
      setWalletChainId(Number.parseInt(chainHex, 16));
    } catch {
      // user cancelled
    }
  };

  const handleCloseWallet = useCallback(() => setWalletOpen(false), []);
  const handleRequireWallet = useCallback(() => {
    setWalletError(null);
    setWalletOpen(true);
  }, []);

  const handlePrimaryCta = () => {
    if (route !== 'app') {
      navigate('app');
    } else if (walletAddress) {
      setWalletAddress(null);
      setWalletChainId(null);
      setWalletClient(null);
      setActiveProvider(null);
      setWalletName('');
    } else {
      setWalletError(null);
      setWalletOpen(true);
    }
  };

  return (
    <div className="hk" data-theme={theme}>
      <div className="grain" aria-hidden="true" />

      {/* QA Medium #5 & Low #7: 320px & 390px overflow-free responsive header (even with connected wallet) */}
      <header className="sticky top-0 z-40 px-2.5 sm:px-8 pt-3 sm:pt-4">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-5 py-1.5 sm:py-0 sm:min-h-[56px] rounded-2xl sm:rounded-full glass-panel flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          {/* Primary Row: always fits cleanly inside 320px */}
          <div className="w-full sm:w-auto flex items-center justify-between gap-1.5 min-w-0">
            <button
              onClick={() => navigate('landing')}
              className="min-h-[44px] min-w-[44px] px-1 flex items-center gap-2 cursor-pointer shrink-0"
              aria-label="Hokora Home"
            >
              <HokoraMark size={24} />
              <span className="hidden min-[360px]:inline font-display text-xs sm:text-base font-semibold tracking-[0.16em]">
                HOKORA
              </span>
            </button>

            <nav
              aria-label="Primary navigation"
              className="flex items-center gap-0.5 text-xs font-medium p-0.5 sm:p-1 rounded-full shrink-0"
              style={{ background: 'var(--bg-elev)' }}
            >
              <button
                aria-current={route === 'landing' ? 'page' : undefined}
                onClick={() => navigate('landing')}
                className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 rounded-full cursor-pointer transition-colors"
                style={{
                  background: route === 'landing' ? 'var(--pill-bg)' : 'transparent',
                  color: route === 'landing' ? 'var(--pill-ink)' : 'var(--muted)',
                }}
              >
                <span className="sm:hidden">Home</span>
                <span className="hidden sm:inline">Landing</span>
              </button>
              <button
                aria-current={route === 'app' ? 'page' : undefined}
                onClick={() => navigate('app')}
                className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 rounded-full cursor-pointer transition-colors"
                style={{
                  background: route === 'app' ? 'var(--pill-bg)' : 'transparent',
                  color: route === 'app' ? 'var(--pill-ink)' : 'var(--muted)',
                }}
              >
                <span className="sm:hidden">App</span>
                <span className="hidden sm:inline">App Dashboard</span>
              </button>
            </nav>

            {/* Compact 44x44 circular theme button on <640px so 320px NEVER clips */}
            <button
              onClick={() => setTheme((t) => (t === 'night' ? 'day' : 'night'))}
              className="sm:hidden w-11 h-11 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              style={{ background: 'var(--bg-elev)', border: '1px solid var(--line-hi)' }}
              aria-label={`Switch to ${theme === 'night' ? 'Day' : 'Night'} theme`}
              title="Switch Day (Warm Washi) / Night (Obsidian)"
            >
              <span>{theme === 'night' ? '☾' : '☀'}</span>
            </button>
          </div>

          {/* Right Desktop Controls + Mobile /app Full-Width Wallet Row (Zero Clipping at 320px/390px!) */}
          <div
            className={`${
              route === 'app' ? 'flex' : 'hidden sm:flex'
            } items-center justify-end gap-2 w-full sm:w-auto shrink-0`}
          >
            <button
              onClick={() => setTheme((t) => (t === 'night' ? 'day' : 'night'))}
              className="hidden sm:inline-flex orb-toggle-btn shrink-0"
              aria-label={`Switch to ${theme === 'night' ? 'Day' : 'Night'} theme`}
              title="Switch Day (Warm Washi) / Night (Obsidian)"
            >
              <span className="orb-toggle">
                <span className="orb-thumb">{theme === 'night' ? '☾' : '☀'}</span>
              </span>
            </button>

            <button
              onClick={handlePrimaryCta}
              className="min-h-[44px] w-full sm:w-auto px-3.5 sm:px-4 py-2 rounded-xl sm:rounded-full text-xs font-semibold tracking-wide cursor-pointer transition-colors flex items-center justify-center gap-2 max-w-full"
              style={{ background: 'var(--pill-bg)', color: 'var(--pill-ink)' }}
            >
              {route === 'app' && walletAddress && (
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--emerald)' }} />
              )}
              <span className="truncate">
                {route !== 'app'
                  ? 'Launch App →'
                  : walletAddress
                  ? (
                    <>
                      <span className="sm:hidden">{shortAddr(walletAddress)}</span>
                      <span className="hidden sm:inline">
                        {walletName ? `${walletName} · ` : ''}
                        {shortAddr(walletAddress)}
                      </span>
                    </>
                  )
                  : 'Connect Wallet'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {route === 'not-found' ? (
        <main className="max-w-xl mx-auto px-4 py-24 text-center space-y-5">
          <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            404 · ROUTE NOT FOUND
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold">
            This page does not exist.
          </h1>
          <p className="text-sm" style={{ color: 'var(--ink-2)' }}>
            The requested path <code className="mono">{window.location.pathname}</code> is not a
            valid Hokora route.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={() => navigate('landing')}
              className="min-h-[44px] px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              style={{ background: 'var(--pill-bg)', color: 'var(--pill-ink)' }}
            >
              ← Back to Landing
            </button>
            <button
              onClick={() => navigate('app')}
              className="min-h-[44px] px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              style={{ background: 'var(--accent-btn)', color: '#fff' }}
            >
              Open Dashboard →
            </button>
          </div>
        </main>
      ) : route === 'landing' ? (
        <LandingPage
          snapshot={snapshot}
          rpcError={rpcError}
          onLaunchApp={() => navigate('app')}
        />
      ) : (
        <AppDashboard
          snapshot={snapshot}
          loadingSnapshot={loadingSnapshot}
          rpcError={rpcError}
          lastSyncedAt={lastSyncedAt}
          walletAddress={walletAddress}
          walletChainId={walletChainId}
          walletClient={walletClient}
          onRefresh={refreshChain}
          onRequireWallet={handleRequireWallet}
          onSwitchToSepolia={handleSwitchToSepolia}
        />
      )}

      <WalletModal
        open={walletOpen}
        discovered={discovered}
        error={walletError}
        connecting={connectingId}
        onClose={handleCloseWallet}
        onSelectWallet={handleSelectWallet}
      />
    </div>
  );
}

export default App;
