import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { POPULAR_WALLETS, type DiscoveredProvider } from '../lib/wallet';
import { WalletBrandIcon } from './Icons';

interface WalletModalProps {
  open: boolean;
  discovered: DiscoveredProvider[];
  error: string | null;
  connecting: string | null;
  onClose: () => void;
  onSelectWallet: (walletId: string, discoveredProvider?: DiscoveredProvider) => void;
}

export function WalletModal({
  open,
  discovered,
  error,
  connecting,
  onClose,
  onSelectWallet,
}: WalletModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Capture trigger BEFORE focusing modal, then move focus inside & restore reliably on close
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (!dialogRef.current || !dialogRef.current.contains(active))) {
      previousFocusRef.current = active;
    }
    closeBtnRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const raf = requestAnimationFrame(() => {
      if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
        closeBtnRef.current?.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown);
      const restoreTarget = previousFocusRef.current;
      if (restoreTarget && document.contains(restoreTarget)) {
        restoreTarget.focus({ preventScroll: true });
        requestAnimationFrame(() => {
          if (
            document.contains(restoreTarget) &&
            (document.activeElement === document.body || document.activeElement === null)
          ) {
            restoreTarget.focus({ preventScroll: true });
          }
        });
      }
    };
  }, [open]);

  if (!open) return null;

  const findProvider = (rdnsMatch: string[]) =>
    discovered.find((d) =>
      rdnsMatch.some((r) => d.info.rdns.toLowerCase().includes(r.toLowerCase()))
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(5, 6, 10, 0.68)', backdropFilter: 'blur(8px)' }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-3xl p-6 space-y-4 card-soft shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between pb-3 border-b"
          style={{ borderColor: 'var(--line)' }}
        >
          <div>
            <div id="wallet-modal-title" className="text-base font-semibold font-display">
              Connect Wallet
            </div>
            <div className="text-xs mono mt-0.5" style={{ color: 'var(--muted)' }}>
              Ethereum Sepolia Testnet (Chain ID 11155111)
            </div>
          </div>
          <button
            ref={closeBtnRef}
            onClick={onClose}
            aria-label="Close wallet modal"
            className="min-w-[44px] min-h-[44px] text-xs mono px-2.5 py-1 rounded-xl cursor-pointer flex items-center justify-center"
            style={{ background: 'var(--bg-elev)', color: 'var(--muted)' }}
          >
            ESC
          </button>
        </div>

        <div
          className="p-3 rounded-xl text-xs leading-relaxed"
          style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
        >
          <strong>Demo mode is safe &amp; gas-free:</strong> Interactive Demo never requests
          signatures. Connect a wallet only for real Ethereum Sepolia on-chain actions.
        </div>

        {error && (
          <div
            className="p-3 rounded-xl text-xs mono"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
          {POPULAR_WALLETS.map((w) => {
            const found = findProvider(w.rdnsMatch);
            const isConnecting = connecting === w.id;
            return (
              <button
                key={w.id}
                disabled={Boolean(connecting)}
                onClick={() => onSelectWallet(w.id, found)}
                className="min-h-[52px] p-3 rounded-2xl flex items-center gap-3 cursor-pointer transition-all hover:opacity-90 text-left disabled:opacity-50"
                style={{
                  background: 'var(--bg-elev)',
                  border: found ? '1px solid var(--emerald)' : '1px solid var(--line)',
                }}
              >
                {found?.info.icon ? (
                  <img
                    src={found.info.icon}
                    alt={w.name}
                    className="w-7 h-7 rounded-lg shrink-0"
                  />
                ) : (
                  <WalletBrandIcon id={w.id} />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-xs sm:text-sm truncate">
                    {isConnecting ? 'Connecting...' : w.name}
                  </div>
                  <div
                    className="text-[10px] mono truncate"
                    style={{ color: found ? 'var(--emerald)' : 'var(--muted)' }}
                  >
                    {found ? 'Installed' : w.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="pt-2 border-t text-[11px] mono text-center"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          EIP-6963 Auto-Discovery · Non-Custodial Sepolia Signer
        </div>
      </div>
    </div>
  );
}
