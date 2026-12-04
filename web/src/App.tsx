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

  // Wallet state (EIP-6963 + injected fallback)
  const [discovered, setDiscovered] = useState<DiscoveredProvider[]>([]);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletAddress, setWalletAddress] = useState<Address | null>(null);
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
      setWalletAddress(res.address);
      setWalletClient(res.walletClient);
      setWalletName(discoveredProvider?.info.name ?? walletId);
      setWalletOpen(false);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection rejected.');
    } finally {
      setConnectingId(null);
    }
  };

  const handlePrimaryCta = () => {
    if (route === 'landing') {
      navigate('app');
    } else if (walletAddress) {
      setWalletAddress(null);
      setWalletClient(null);
      setWalletName('');
    } else {
      setWalletError(null);
      setWalletOpen(true);
    }
  };

  return (
    <div className="hk" data-theme={theme}>
      <div className="grain" />

      {/* FLOATING MINIMAL NAVBAR */}
      <header className="sticky top-0 z-40 px-4 sm:px-8 pt-4">
        <div className="max-w-6xl mx-auto h-14 px-4 sm:px-5 rounded-full glass-panel flex items-center justify-between gap-3">
          <button onClick={() => navigate('landing')} className="flex items-center gap-2.5 cursor-pointer">
            <HokoraMark size={26} />
            <span className="font-display text-sm sm:text-base font-semibold tracking-[0.22em]">
              HOKORA
            </span>
          </button>

          <nav
            className="flex items-center gap-1 text-xs font-medium p-1 rounded-full"
            style={{ background: 'var(--bg-elev)' }}
          >
            <button
              onClick={() => navigate('landing')}
              className="px-3.5 py-1.5 rounded-full cursor-pointer transition-all"
              style={{
                background: route === 'landing' ? 'var(--pill-bg)' : 'transparent',
                color: route === 'landing' ? 'var(--pill-ink)' : 'var(--muted)',
              }}
            >
              Landing
            </button>
            <button
              onClick={() => navigate('app')}
              className="px-3.5 py-1.5 rounded-full cursor-pointer transition-all"
              style={{
                background: route === 'app' ? 'var(--pill-bg)' : 'transparent',
                color: route === 'app' ? 'var(--pill-ink)' : 'var(--muted)',
              }}
            >
              App Dashboard
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setTheme((t) => (t === 'night' ? 'day' : 'night'))}
              className="orb-toggle"
              aria-label="Toggle Day and Night Theme"
              title="Switch Day (Warm Washi) / Night (Obsidian)"
            >
              <span className="orb-thumb">{theme === 'night' ? '☾' : '☀'}</span>
            </button>

            <button
              onClick={handlePrimaryCta}
              className="px-4 py-2 rounded-full text-xs font-semibold tracking-wide cursor-pointer transition-all flex items-center gap-2"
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
                  : 'Connect Wallet'}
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
          walletAddress={walletAddress}
          walletClient={walletClient}
          onRefresh={refreshChain}
          onRequireWallet={() => setWalletOpen(true)}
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
