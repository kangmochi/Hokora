import React, { useEffect, useRef, useState } from 'react';
import {
  CONTRACTS,
  ETHERSCAN_BASE,
  shortAddr,
  type LiveProtocolSnapshot,
} from '../lib/contracts';
import { HokoraMark } from './Icons';

interface LandingPageProps {
  snapshot: LiveProtocolSnapshot | null;
  onLaunchApp: () => void;
}

const LIFECYCLE_STEPS = [
  {
    title: '01 · Active',
    color: 'var(--accent)',
    desc: 'The CCA bid is locked inside its isolated BidPod clone; the ERC-721 claim is active and freely tradable on CCABidRegistry.',
  },
  {
    title: '02 · Exited',
    color: 'var(--amber)',
    desc: 'exit() has settled the CCA bid and cached tokensFilled. The claim waits safely for claimBlock—the ERC-721 is never burned early.',
  },
  {
    title: '03 · Settled',
    color: 'var(--emerald)',
    desc: 'finalize() claims any remaining tokens, sweeps the entire pod balance to the latest ERC-721 holder, and burns the claim NFT.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'What happens if an outsider calls exitBid or claimTokens before me?',
    a: 'Nothing is lost. Because the BidPod contract itself is recorded as the CCA bid owner, all tokens and refunds always land inside the pod. When finalize() runs, the full pod balance sweeps straight to the latest ERC-721 holder.',
  },
  {
    q: 'What if the CCA auction fails to graduate?',
    a: 'Once the failed auction ends, withdraw() exits the bid and returns 100% of the refunded currency from the pod to the current ERC-721 claim holder without waiting for a claim block.',
  },
  {
    q: 'How does Bloxchain GuardController protect autonomous agents?',
    a: 'The Buyer Agent executes through a governed Bloxchain BasicAccount. On-chain policy strictly allowlists CCABidRegistry.buyBidClaim within a fixed budget cap—any unauthorized target, selector, or overspend reverts automatically on-chain.',
  },
  {
    q: 'Why wrap each bid in a BidPod instead of forking Uniswap CCA?',
    a: 'Wrapping bids in EIP-1167 minimal-proxy BidPod clones makes Hokora immediately compatible with canonical Uniswap CCA v2.1.0 auctions with zero protocol fork, while giving CCABidRegistry one unified ERC-721 entrypoint.',
  },
];

export function LandingPage({ snapshot, onLaunchApp }: LandingPageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [intentCmd, setIntentCmd] = useState('buyBidClaim(tokenId: 1, maxAsk: 0.0004 ETH)');
  const [deckCenter, setDeckCenter] = useState(0);
  const [lcIdx, setLcIdx] = useState(0);
  const [guardAllow, setGuardAllow] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Living ambient ember canvas in Hero
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sparks = Array.from({ length: 34 }, () => ({
      x: Math.random(),
      y: Math.random(),
      vy: 0.00022 + Math.random() * 0.00045,
      vx: (Math.random() - 0.5) * 0.00016,
      r: 1 + Math.random() * 1.5,
      a: 0.14 + Math.random() * 0.34,
    }));

    let rafId = 0;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      const rootEl = document.querySelector('.hk');
      const accent = rootEl
        ? getComputedStyle(rootEl).getPropertyValue('--accent').trim() || '#F03852'
        : '#F03852';

      for (const s of sparks) {
        s.y -= s.vy;
        s.x += s.vx;
        if (s.y < 0.02) {
          s.y = 0.96;
          s.x = Math.random();
        }
        ctx.fillStyle = accent;
        ctx.globalAlpha = s.a;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const liveBlockLabel = snapshot
    ? `Block #${snapshot.blockNumber.toLocaleString()}`
    : 'Sepolia #12,267,518';

  const deckPods = [
    {
      id: '#01',
      title: 'BidPod-01 (Claim A)',
      seal: '済 · SETTLED',
      sealColor: 'var(--emerald)',
      k1: 'POD ADDRESS',
      v1: shortAddr('0x43ee092E680Cc75c10CB5243278A6F31aDc7C2fe'),
      k2: 'TRADED ASK',
      v2: '0.0004 ETH',
      footLeft: 'Mid-auction trade blk #12267473',
      footRight: 'Swept to Buyer ✓',
    },
    {
      id: '#02',
      title: 'BidPod-02 (Claim B)',
      seal: '済 · SETTLED',
      sealColor: 'var(--emerald)',
      k1: 'POD ADDRESS',
      v1: shortAddr('0xEDF692a34fE85752D61E9AEE05ed57d0202aBBe9'),
      k2: 'LISTED ASK',
      v2: '0.0008 ETH',
      footLeft: 'Finalized blk #12267519',
      footRight: '0 Stuck Funds ✓',
    },
    {
      id: '#03',
      title: 'BidPod-03 (Live Demo)',
      seal: '売 · LISTED',
      sealColor: 'var(--accent)',
      k1: 'LOCKED BID',
      v1: '0.0020 ETH',
      k2: 'ASK PRICE',
      v2: '0.0014 ETH',
      footLeft: 'Partial fill signal · 64%',
      footRight: 'Guard Allowlisted ✓',
    },
  ];

  return (
    <main>
      {/* HERO WITH LIVING AMBIENT CANVAS */}
      <section className="hero-atmosphere pt-14 sm:pt-20 pb-14 px-4 sm:px-8">
        <div className="horizon-glow" />
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />

        <div className="max-w-4xl mx-auto text-center relative z-10 space-y-6">
          <div
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full glass-panel text-xs mono"
            style={{ color: 'var(--ink-2)' }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--emerald)' }} />
            <span>Ethereum Sepolia · Canonical Uniswap CCA v2.1.0</span>
          </div>

          <h1 className="font-display text-4xl sm:text-6xl font-semibold tracking-[-0.035em] leading-[1.05]">
            Liquidity for bids still
            <br className="hidden sm:inline" /> locked in clearing.
          </h1>

          <p
            className="max-w-xl mx-auto text-sm sm:text-base leading-relaxed"
            style={{ color: 'var(--ink-2)' }}
          >
            Hokora wraps every <strong>Uniswap Continuous Clearing Auction</strong> bid into an
            isolated <code className="mono">BidPod</code> clone and mints a transferable{' '}
            <strong>ERC-721 claim</strong>—governed on-chain by Bloxchain agents.
          </p>

          {/* Interactive Glass Command Bar + Chips */}
          <div className="max-w-xl mx-auto pt-1 space-y-3">
            <div className="p-2 rounded-2xl glass-panel flex items-center justify-between gap-2 shadow-lg">
              <div
                className="flex items-center gap-2.5 pl-3 text-xs sm:text-sm min-w-0"
                style={{ color: 'var(--muted)' }}
              >
                <span className="serif-jp text-base shrink-0" style={{ color: 'var(--accent)' }}>
                  祠
                </span>
                <span className="mono truncate">{intentCmd}</span>
              </div>
              <button
                onClick={onLaunchApp}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer shrink-0 transition-opacity hover:opacity-90"
                style={{ background: 'var(--accent)', color: '#fff' }}
              >
                Open Terminal →
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <button
                onClick={() => setIntentCmd('buyBidClaim(tokenId: 1, maxAsk: 0.0004 ETH)')}
                className="px-3 py-1.5 rounded-full glass-panel cursor-pointer"
                style={{ color: 'var(--ink-2)' }}
              >
                Inspect BidPod #01
              </button>
              <button
                onClick={() => setIntentCmd('GuardController.verify(CCABidRegistry.buyBidClaim)')}
                className="px-3 py-1.5 rounded-full glass-panel cursor-pointer"
                style={{ color: 'var(--ink-2)' }}
              >
                Test Bloxchain Guard
              </button>
              <button
                onClick={() => setIntentCmd('finalize(tokenId: 1) → sweep to holder')}
                className="px-3 py-1.5 rounded-full glass-panel cursor-pointer"
                style={{ color: 'var(--ink-2)' }}
              >
                Simulate Settlement
              </button>
              <a
                href="https://github.com/kangmochi/Hokora"
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-full glass-panel mono transition-opacity hover:opacity-80"
                style={{ color: 'var(--ink)' }}
              >
                Read Docs / GitHub ↗
              </a>
            </div>
          </div>
        </div>

        {/* OVERLAPPING LIVE PRODUCT PREVIEW WINDOW */}
        <div className="max-w-5xl mx-auto mt-12 relative z-10">
          <div className="rounded-[24px] p-5 sm:p-7 glass-panel shadow-2xl">
            <div
              className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="flex items-center gap-3">
                <div className="flex gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full opacity-40" style={{ background: 'var(--ink)' }} />
                  <span className="w-2.5 h-2.5 rounded-full opacity-25" style={{ background: 'var(--ink)' }} />
                  <span className="w-2.5 h-2.5 rounded-full opacity-15" style={{ background: 'var(--ink)' }} />
                </div>
                <span className="text-xs mono" style={{ color: 'var(--muted)' }}>
                  hokora.app / sepolia · registry {shortAddr(CONTRACTS.registry)}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs mono">
                <span
                  className="px-2.5 py-1 rounded-full"
                  style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                >
                  {snapshot?.isGraduated ? 'Graduated · CCA v2.1' : 'Live · CCA v2.1'}
                </span>
                <span
                  className="px-2.5 py-1 rounded-full"
                  style={{ background: 'var(--bg-elev)', color: 'var(--ink-2)' }}
                >
                  {liveBlockLabel}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 pt-5 items-stretch">
              {/* Live Clearing Curve */}
              <div
                className="md:col-span-7 rounded-2xl p-5 flex flex-col justify-between"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div
                      className="text-xs mono uppercase tracking-wider"
                      style={{ color: 'var(--muted)' }}
                    >
                      CCA Clearing Trajectory
                    </div>
                    <div className="text-2xl font-semibold mono mt-1">
                      0.0004 ETH{' '}
                      <span className="text-xs font-normal" style={{ color: 'var(--emerald)' }}>
                        Mid-auction trade verified
                      </span>
                    </div>
                  </div>
                  <span className="hanko">競 · CCA</span>
                </div>

                <svg viewBox="0 0 420 120" className="w-full h-28 mt-3 overflow-visible" fill="none">
                  <defs>
                    <linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#F03852" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#F03852" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <line x1="0" y1="30" x2="420" y2="30" stroke="var(--line)" strokeDasharray="3 4" />
                  <line x1="0" y1="75" x2="420" y2="75" stroke="var(--line)" strokeDasharray="3 4" />
                  <line
                    x1="0"
                    y1="48"
                    x2="420"
                    y2="48"
                    stroke="var(--accent)"
                    strokeOpacity="0.45"
                    strokeDasharray="4 4"
                  />
                  <text
                    x="6"
                    y="40"
                    fill="var(--accent)"
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                  >
                    BidPod #01 maxPrice threshold
                  </text>
                  <path
                    d="M0 98 C65 92, 110 86, 165 76 C220 66, 270 58, 330 46 C365 40, 395 36, 420 34 L420 118 L0 118 Z"
                    fill="url(#curveFill)"
                  />
                  <path
                    d="M0 98 C65 92, 110 86, 165 76 C220 66, 270 58, 330 46 C365 40, 395 36, 420 34"
                    stroke="var(--accent)"
                    strokeWidth="2.2"
                  />
                  <circle cx="330" cy="46" r="8" fill="var(--accent)" className="curve-pulse" />
                  <circle cx="330" cy="46" r="4.5" fill="var(--accent)" />
                </svg>

                <div className="flex justify-between text-xs mono pt-2" style={{ color: 'var(--muted)' }}>
                  <span>Start #12267450</span>
                  <span>Trade #473</span>
                  <span>End #490</span>
                  <span>Claim #495</span>
                </div>
              </div>

              {/* Featured BidPod Card */}
              <div
                className="md:col-span-5 rounded-2xl p-5 flex gap-4 justify-between"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)' }}
              >
                <div
                  className="flex flex-col justify-between items-center py-1 text-[10px] mono select-none"
                  style={{ color: 'var(--muted)' }}
                >
                  <span>01</span>
                  <div className="w-px flex-1 my-1.5 relative" style={{ background: 'var(--line-hi)' }}>
                    <span
                      className="absolute top-1/3 -left-1 w-2.5 h-px"
                      style={{ background: 'var(--accent)' }}
                    />
                    <span
                      className="absolute top-2/3 -left-1 w-2.5 h-px"
                      style={{ background: 'var(--emerald)' }}
                    />
                  </div>
                  <span className="serif-jp">祠</span>
                </div>

                <div className="flex-1 flex flex-col justify-between space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-xs mono" style={{ color: 'var(--muted)' }}>
                        ERC-721 CLAIM · #01
                      </div>
                      <div className="text-lg font-semibold font-display mt-0.5">BidPod-01</div>
                    </div>
                    <span className="hanko">売 · LISTED</span>
                  </div>

                  <div
                    className="grid grid-cols-2 gap-3 py-3 border-y text-xs mono"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <div>
                      <div style={{ color: 'var(--muted)' }}>SEPOLIA POD</div>
                      <div className="text-sm font-semibold mt-0.5">0x43ee...C2fe</div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--muted)' }}>ASK PRICE</div>
                      <div
                        className="text-sm font-semibold mt-0.5"
                        style={{ color: 'var(--accent)' }}
                      >
                        0.0004 ETH
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={onLaunchApp}
                    className="w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all hover:opacity-90"
                    style={{ background: 'var(--pill-bg)', color: 'var(--pill-ink)' }}
                  >
                    Trade in App Dashboard →
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* ECOSYSTEM & PROTOCOL STACK STRIP */}
          <div
            className="mt-8 py-4 px-5 rounded-2xl flex flex-wrap items-center justify-around gap-6 text-xs mono"
            style={{ background: 'var(--bg-elev)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full" style={{ background: '#FF007A' }} />
              Uniswap CCA v2.1.0
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full" style={{ background: '#627EEA' }} />
              Ethereum Sepolia
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--emerald)' }} />
              Bloxchain GuardController
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--amber)' }} />
              ERC-721 CCABidRegistry
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--ink-2)' }} />
              Foundry Verified
            </span>
          </div>
        </div>
      </section>

      {/* INTERACTIVE 3D FANNED BIDPOD SPECIMEN DECK */}
      <section className="py-16 px-4 sm:px-8 border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
              Interactive Specimen Deck
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight leading-tight">
              Inspect live BidPods before entering the market.
            </h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
              Click any fanned card or use the arrows to flip through deployed{' '}
              <code className="mono">BidPod</code> claims. Each clone holds exactly one CCA bid—immune
              to external exit or claim griefing.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => setDeckCenter((c) => (c + 2) % 3)}
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line-hi)' }}
              >
                ←
              </button>
              <button
                onClick={() => setDeckCenter((c) => (c + 1) % 3)}
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--line-hi)' }}
              >
                →
              </button>
              <span className="ml-2 text-xs mono" style={{ color: 'var(--muted)' }}>
                0{deckCenter + 1} / 03
              </span>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="deck-stage">
              {deckPods.map((pod, i) => {
                const diff = (i - deckCenter + 3) % 3;
                const pos = diff === 0 ? 'center' : diff === 1 ? 'right' : 'left';
                return (
                  <div
                    key={pod.id}
                    data-pos={pos}
                    onClick={() => setDeckCenter(i)}
                    className="deck-card p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-[11px] mono" style={{ color: 'var(--muted)' }}>
                          ERC-721 · TOKEN {pod.id}
                        </div>
                        <div className="text-base font-semibold font-display mt-0.5">
                          {pod.title} <span className="serif-jp text-xs opacity-50">祠</span>
                        </div>
                      </div>
                      <span
                        className="hanko"
                        style={{ borderColor: pod.sealColor, color: pod.sealColor }}
                      >
                        {pod.seal}
                      </span>
                    </div>
                    <div
                      className="grid grid-cols-2 gap-3 py-3 border-y text-xs mono"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      <div>
                        <div style={{ color: 'var(--muted)' }}>{pod.k1}</div>
                        <div className="font-semibold mt-0.5">{pod.v1}</div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--muted)' }}>{pod.k2}</div>
                        <div className="font-semibold mt-0.5" style={{ color: pod.sealColor }}>
                          {pod.v2}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-between text-xs mono" style={{ color: 'var(--muted)' }}>
                      <span>{pod.footLeft}</span>
                      <span style={{ color: 'var(--emerald)' }}>{pod.footRight}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* DUAL TRACK CARDS: 3-STAGE INTERACTIVE LIFECYCLE + LIVE GUARD TOGGLE */}
      <section className="py-14 px-4 sm:px-8">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Warm Track */}
          <div
            className="rounded-[24px] p-7 sm:p-8 flex flex-col justify-between gap-7"
            style={{ background: 'var(--track-warm)', border: '1px solid var(--line)' }}
          >
            <div className="space-y-3">
              <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
                01 · Transferable Claims
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">
                One BidPod per bid.
                <br />
                Zero accounting ambiguity.
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                Each clone owns its CCA bid directly. Select any stage below to inspect how the
                ERC-721 claim transitions without ever stranding tokens or refunds.
              </p>
            </div>

            <div className="rounded-2xl p-4 glass-panel space-y-3 text-xs mono">
              <div className="grid grid-cols-3 gap-2">
                {LIFECYCLE_STEPS.map((step, i) => (
                  <button
                    key={step.title}
                    onClick={() => setLcIdx(i)}
                    className="text-left space-y-1.5 cursor-pointer transition-opacity"
                    style={{ opacity: lcIdx === i ? 1 : 0.45 }}
                  >
                    <div className="h-1.5 rounded-full" style={{ background: step.color }} />
                    <div className="font-semibold">{step.title}</div>
                  </button>
                ))}
              </div>
              <div
                className="pt-2 border-t text-[11px] leading-relaxed"
                style={{ borderColor: 'var(--line)', color: 'var(--ink-2)' }}
              >
                <strong style={{ color: LIFECYCLE_STEPS[lcIdx].color }}>
                  {LIFECYCLE_STEPS[lcIdx].title}:
                </strong>{' '}
                {LIFECYCLE_STEPS[lcIdx].desc}
              </div>
            </div>
          </div>

          {/* Cool Track */}
          <div
            className="rounded-[24px] p-7 sm:p-8 flex flex-col justify-between gap-7"
            style={{ background: 'var(--track-cool)', border: '1px solid var(--line)' }}
          >
            <div className="space-y-3">
              <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--emerald)' }}>
                02 · Governed Execution
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">
                Deterministic agents,
                <br />
                bounded by on-chain policy.
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                <code className="mono">Bloxchain GuardController</code> enforces target contract,
                function selector, and budget cap directly on-chain. Test both paths below:
              </p>
            </div>

            <div className="rounded-2xl p-4 glass-panel space-y-3 text-xs mono">
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setGuardAllow(true)}
                    className="px-2.5 py-1 rounded-lg cursor-pointer"
                    style={{
                      background: guardAllow ? 'var(--emerald-soft)' : 'var(--bg-elev)',
                      color: guardAllow ? 'var(--emerald)' : 'var(--muted)',
                    }}
                  >
                    buyBidClaim()
                  </button>
                  <button
                    onClick={() => setGuardAllow(false)}
                    className="px-2.5 py-1 rounded-lg cursor-pointer"
                    style={{
                      background: !guardAllow ? 'var(--accent-soft)' : 'var(--bg-elev)',
                      color: !guardAllow ? 'var(--accent)' : 'var(--muted)',
                    }}
                  >
                    withdrawAll()
                  </button>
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
              <div
                className="pt-2 border-t text-[11px]"
                style={{
                  borderColor: 'var(--line)',
                  color: guardAllow ? 'var(--emerald)' : 'var(--accent)',
                }}
              >
                {guardAllow
                  ? `PASS · Target CCABidRegistry (${shortAddr(CONTRACTS.registry)}) & buyBidClaim selector allowlisted.`
                  : 'REVERT GuardController · SelectorNotAllowed(withdrawAll) blocked on-chain before execution.'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECURITY & PROTOCOL INVARIANTS HUB */}
      <section className="py-14 px-4 sm:px-8 border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--emerald)' }}>
                Security & Invariants · 保証
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                Engineered against griefing and stuck funds.
              </h2>
            </div>
            <a
              href={`${ETHERSCAN_BASE}/address/${CONTRACTS.registry}`}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-full text-xs mono"
              style={{ background: 'var(--bg-elev)', border: '1px solid var(--line-hi)', color: 'var(--ink-2)' }}
            >
              Inspect Registry on Sepolia Etherscan ↗
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                num: 'INVARIANT 01',
                jp: '防',
                title: 'Grief-Proof External Exit & Claim',
                body: 'CCA claimTokens is permissionless, yet always pays the bid owner (BidPod). Outsiders triggering exit or claim early can never steal or trap funds.',
              },
              {
                num: 'INVARIANT 02',
                jp: '祠',
                title: '1 Bid = 1 Isolated BidPod Clone',
                body: 'Every bid gets its own EIP-1167 minimal-proxy escrow with zero fill math inside the pod—guaranteeing clean attribution of tokens and refunds.',
              },
              {
                num: 'INVARIANT 03',
                jp: '正',
                title: 'Canonical Uniswap CCA v2.1.0',
                body: 'Hokora never forks Uniswap CCA contracts. Every wrapped bid submits directly to the official canonical CCA v2.1.0 auction on Ethereum Sepolia.',
              },
              {
                num: 'INVARIANT 04',
                jp: '結界',
                title: 'On-Chain Bloxchain Guard Policy',
                body: 'Autonomous Buyer Agent execution is strictly scoped to CCABidRegistry.buyBidClaim within a budget cap—non-allowlisted calls revert on-chain.',
              },
            ].map((inv) => (
              <div key={inv.num} className="card-soft p-6 space-y-2">
                <div className="flex items-center justify-between text-xs mono">
                  <span style={{ color: 'var(--emerald)' }}>{inv.num}</span>
                  <span className="serif-jp opacity-50">{inv.jp}</span>
                </div>
                <h3 className="text-base font-semibold font-display">{inv.title}</h3>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>
                  {inv.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ ACCORDION */}
      <section className="py-14 px-4 sm:px-8 border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <div className="text-xs mono uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
              Frequently Asked Questions
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              Key questions about Hokora
            </h2>
          </div>

          <div className="space-y-3">
            {FAQ_ITEMS.map((item, i) => {
              const isOpen = openFaq === i;
              return (
                <div key={item.q} className="card-soft overflow-hidden">
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <span className="text-sm font-semibold">{item.q}</span>
                    <span className="mono text-sm" style={{ color: 'var(--accent)' }}>
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  {isOpen && (
                    <div
                      className="px-5 pb-4 text-xs sm:text-sm leading-relaxed"
                      style={{ color: 'var(--ink-2)' }}
                    >
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SOLID WEB3 PROTOCOL FOOTER */}
      <footer
        className="mt-10 border-t"
        style={{ borderColor: 'var(--line)', background: 'var(--bg-elev)' }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <HokoraMark size={24} />
              <span className="font-display text-base font-semibold tracking-[0.2em]">HOKORA</span>
            </div>
            <p className="text-xs leading-relaxed max-w-sm" style={{ color: 'var(--muted)' }}>
              Secondary market for transferable ERC-721 claims on locked Uniswap Continuous Clearing
              Auction bids. Deployed on Ethereum Sepolia.
            </p>
            <div
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] mono"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--line)', color: 'var(--emerald)' }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--emerald)' }} />
              All Sepolia Contracts Operational
            </div>
          </div>

          <div className="md:col-span-2 space-y-2.5 text-xs">
            <div className="font-semibold mono uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
              Protocol
            </div>
            <div className="space-y-1.5" style={{ color: 'var(--ink-2)' }}>
              <div>
                <button onClick={onLaunchApp} className="cursor-pointer hover:underline">
                  BidPod Market
                </button>
              </div>
              <div>
                <a
                  href={`${ETHERSCAN_BASE}/address/${CONTRACTS.registry}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  CCABidRegistry
                </a>
              </div>
              <div>
                <a
                  href={`${ETHERSCAN_BASE}/address/${CONTRACTS.auction}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  CCA Auction
                </a>
              </div>
            </div>
          </div>

          <div className="md:col-span-2 space-y-2.5 text-xs">
            <div className="font-semibold mono uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
              Stack
            </div>
            <div className="space-y-1.5" style={{ color: 'var(--ink-2)' }}>
              <div>Uniswap CCA v2.1.0</div>
              <div>Bloxchain SDK 2.0.2</div>
              <div>
                <a
                  href="https://github.com/kangmochi/Hokora"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  GitHub Repository
                </a>
              </div>
            </div>
          </div>

          <div className="md:col-span-3 space-y-3 text-xs">
            <div className="font-semibold mono uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
              Start Trading
            </div>
            <p style={{ color: 'var(--muted)' }}>
              Connect your Sepolia wallet to inspect live BidPods or verify GuardController policies.
            </p>
            <button
              onClick={onLaunchApp}
              className="px-4 py-2 rounded-full font-semibold cursor-pointer"
              style={{ background: 'var(--pill-bg)', color: 'var(--pill-ink)' }}
            >
              Launch Hokora App →
            </button>
          </div>
        </div>
        <div
          className="border-t py-4 px-4 sm:px-8 text-[11px] mono"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>© 2026 HOKORA · github.com/kangmochi/Hokora</span>
            <span>Canonical CCA v2.1.0 · Zero Protocol Fork</span>
          </div>
        </div>
      </footer>
    </main>
  );
}
