import React from 'react';

export function HokoraMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" fill="none" aria-label="Hokora">
      <path d="M148 110 Q256 138 364 110 L356 125 Q256 151 156 125 Z" fill="var(--accent)" />
      <path
        d="M162 134 Q256 156 350 134 C358 174 378 202 408 212 Q256 230 104 212 C134 202 154 174 162 134 Z"
        fill="var(--shrine-fill)"
      />
      <path d="M256 154 L318 220 L194 220 Z" fill="var(--shrine-cut)" />
      <path d="M256 162 L308 216 L288 216 L256 182 L224 216 L204 216 Z" fill="var(--accent)" />
      <rect x="148" y="244" width="216" height="16" rx="2" fill="var(--accent)" />
      <rect x="166" y="268" width="24" height="98" rx="2" fill="var(--accent)" />
      <rect x="322" y="268" width="24" height="98" rx="2" fill="var(--accent)" />
      <polygon points="256,274 228,318 256,360 284,318" fill="var(--accent)" />
      <rect x="136" y="392" width="240" height="22" rx="2" fill="var(--shrine-fill)" />
    </svg>
  );
}

export function WalletBrandIcon({ id }: { id: string }) {
  switch (id) {
    case 'metamask':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#FFF3E6" />
          <path d="M25.2 6.5L17.4 12.3L18.9 8.8L25.2 6.5Z" fill="#E17726" />
          <path d="M6.8 6.5L14.5 12.4L13.1 8.8L6.8 6.5Z" fill="#E27625" />
          <path d="M22.4 20.6L20.3 23.8L24.8 25L26 20.7L22.4 20.6Z" fill="#E27625" />
          <path d="M6 20.7L7.2 25L11.7 23.8L9.6 20.6L6 20.7Z" fill="#E27625" />
          <path d="M11.4 14.5L10.2 16.4L14.7 16.6L14.5 11.8L11.4 14.5Z" fill="#E27625" />
          <path d="M20.6 14.5L17.4 11.7L17.3 16.6L21.8 16.4L20.6 14.5Z" fill="#E27625" />
          <path d="M11.7 23.8L14.4 22.5L12.1 20.7L11.7 23.8Z" fill="#E27625" />
          <path d="M17.6 22.5L20.3 23.8L19.9 20.7L17.6 22.5Z" fill="#E27625" />
        </svg>
      );
    case 'rabby':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#7084FF" />
          <path
            d="M11 9.5C13.5 9.5 15.6 12.2 16.2 14.5C18.5 14.2 21.8 15.2 22.8 17.8C23.5 19.6 22.3 21.8 20.2 22.2H12.2C9.8 22.2 8.5 20.5 8.8 18.4C9.1 16.6 10.6 15.4 12.2 15C10.4 13.5 9.2 11.2 10 10C10.3 9.6 10.6 9.5 11 9.5Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'coinbase':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#0052FF" />
          <circle cx="16" cy="16" r="9.5" fill="#FFFFFF" />
          <rect x="13" y="13" width="6" height="6" rx="1.4" fill="#0052FF" />
        </svg>
      );
    case 'rainbow':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#174299" />
          <path d="M8 22A12 12 0 0 1 20 10" stroke="#FF494A" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <path d="M11.5 22A8.5 8.5 0 0 1 20 13.5" stroke="#FFDE59" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <path d="M15 22A5 5 0 0 1 20 17" stroke="#00C4FF" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'phantom':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#AB9FF2" />
          <path
            d="M23.5 16.2C23.5 11.4 19.9 8.2 15.5 8.2C11.1 8.2 8 11.8 8 16.4C8 20.6 10.4 23.6 14 23.6C16.2 23.6 17.8 22.3 19.2 22.3C20.2 22.3 21 23 22 23C23.1 23 23.5 20.1 23.5 16.2Z"
            fill="#FFFFFF"
          />
          <circle cx="13.5" cy="15.2" r="1.4" fill="#2C244A" />
          <circle cx="18" cy="15.2" r="1.4" fill="#2C244A" />
        </svg>
      );
    case 'okx':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#111111" />
          <rect x="8" y="8" width="5" height="5" rx="1" fill="#FFFFFF" />
          <rect x="19" y="8" width="5" height="5" rx="1" fill="#FFFFFF" />
          <rect x="13.5" y="13.5" width="5" height="5" rx="1" fill="#FFFFFF" />
          <rect x="8" y="19" width="5" height="5" rx="1" fill="#FFFFFF" />
          <rect x="19" y="19" width="5" height="5" rx="1" fill="#FFFFFF" />
        </svg>
      );
    case 'trust':
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#0500FF" />
          <path d="M16 7L23 10V16.2C23 20.4 19.9 23.6 16 25C12.1 23.6 9 20.4 9 16.2V10L16 7Z" stroke="#FFFFFF" strokeWidth="2" fill="none" />
        </svg>
      );
    default:
      return (
        <svg width="28" height="28" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="8" fill="#3B99FC" />
          <path
            d="M10.2 13.5C13.4 10.4 18.6 10.4 21.8 13.5L22.2 13.9L20.5 15.6L20.1 15.2C17.8 13 14.2 13 11.9 15.2L11.5 15.6L9.8 13.9L10.2 13.5ZM23.6 15.3L25.1 16.8L20.5 21.3L16 16.9L11.5 21.3L6.9 16.8L8.4 15.3L11.5 18.3L16 13.9L20.5 18.3L23.6 15.3Z"
            fill="#FFFFFF"
          />
        </svg>
      );
  }
}
