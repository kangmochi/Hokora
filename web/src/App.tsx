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

type RouteView = 'landing' | 'app';

function readRoute(): RouteView {
  return window.location.pathname.startsWith('/app') ? 'app' : 'landing';
}

export function App() {
  const [route, setRoute] = useState<RouteView>(readRoute);
  const [theme, setTheme] = useState<'night' | 'day'>('night');
  const [snapshot, setSnapshot] = useState<LiveProtocolSnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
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

  const navigate = useCallback((next: RouteView) => {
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
    return listenEip6963((detail) => {
      setDiscovered((prev) =>
        prev.some((p) => p.info.uuid === detail.info.uuid) ? prev : [...prev, detail]
      );
    });
  }, []);

  const refreshChain = useCallback(async () => {
    try {
      setLoadingSnapshot(true);
      const data = await fetchProtocolSnapshot();
      setSnapshot(data);
      setLastSyncedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    } catch {
      // Keep graceful UI fallback if RPC is temporarily unreachable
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
      // ignore if user cancels
    }
  };

  const handlePrimaryCta = () => {
    if (route === 'landing') {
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

      {/* RESPONSIVE FLOATING NAVBAR (390px-safe, zero clipped controls — Audit P1 #4 & #5) */}
      <header className="sticky top-0 z-40 px-3 sm:px-8 pt-3 sm:pt-4">
        <div className="max-w-6xl mx-auto min-h-[56px] px-3 sm:px-5 rounded-full glass-panel flex items-center justify-between gap-2">
          <button
            onClick={() => navigate('landing')}
            className="min-h-[44px] px-1 flex items-center gap-2 cursor-pointer shrink-0"
            aria-label="Hokora Home"
          >
            <HokoraMark size={24} />
            <span className="font-display text-sm sm:text-base font-semibold tracking-[0.18em]">
              HOKORA
            </span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1 text-xs font-medium p-1 rounded-full shrink-0"
            style={{ background: 'var(--bg-elev)' }}
          >
            <button
              aria-current={route === 'landing' ? 'page' : undefined}
              onClick={() => navigate('landing')}
              className="min-h-[44px] min-w-[44px] px-3 sm:px-3.5 py-2 rounded-full cursor-pointer transition-all"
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
              className="min-h-[44px] min-w-[44px] px-3 sm:px-3.5 py-2 rounded-full cursor-pointer transition-all"
              style={{
                background: route === 'app' ? 'var(--pill-bg)' : 'transparent',
                color: route === 'app' ? 'var(--pill-ink)' : 'var(--muted)',
              }}
            >
              <span className="sm:hidden">App</span>
              <span className="hidden sm:inline">App Dashboard</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setTheme((t) => (t === 'night' ? 'day' : 'night'))}
              className="orb-toggle-btn shrink-0"
              aria-label={`Switch to ${theme === 'night' ? 'Day' : 'Night'} theme`}
              title="Switch Day (Warm Washi) / Night (Obsidian)"
            >
              <span className="orb-toggle">
                <span className="orb-thumb">{theme === 'night' ? '☾' : '☀'}</span>
              </span>
            </button>

            {/* Hide Launch App CTA on mobile landing (<640px) so 390px header never clips; always show Connect Wallet on /app */}
            <button
              onClick={handlePrimaryCta}
              className={`${
                route === 'landing' ? 'hidden sm:flex' : 'flex'
              } min-h-[40px] px-3.5 sm:px-4 py-2 rounded-full text-xs font-semibold tracking-wide cursor-pointer transition-all items-center gap-2`}
              style={{ background: 'var(--pill-bg)', color: 'var(--pill-ink)' }}
            >
              {route === 'app' && walletAddress && (
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--emerald)' }} />
              )}
              <span>
                {route === 'landing'
                  ? 'Launch App →'
                  : walletAddress
                  ? `${walletName ? `${walletName} · ` : ''}${shortAddr(walletAddress)}`
                  : 'Connect'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {route === 'landing' ? (
        <LandingPage snapshot={snapshot} onLaunchApp={() => navigate('app')} />
      ) : (
        <AppDashboard
          snapshot={snapshot}
          loadingSnapshot={loadingSnapshot}
          lastSyncedAt={lastSyncedAt}
          walletAddress={walletAddress}
          walletChainId={walletChainId}
          walletClient={walletClient}
          onRefresh={refreshChain}
          onRequireWallet={() => setWalletOpen(true)}
          onSwitchToSepolia={handleSwitchToSepolia}
        />
      )}

      <WalletModal
        open={walletOpen}
        discovered={discovered}
        error={walletError}
        connecting={connectingId}
        onClose={() => setWalletOpen(false)}
        onSelectWallet={handleSelectWallet}
      />
    </div>
  );
}

export default App;
