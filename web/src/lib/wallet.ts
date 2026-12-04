import { createWalletClient, custom, type Address, type EIP1193Provider } from 'viem';
import { sepolia } from 'viem/chains';

export interface DiscoveredProvider {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: EIP1193Provider;
}

export interface WalletOption {
  id: string;
  name: string;
  subtitle: string;
  rdnsMatch: string[];
}

export const POPULAR_WALLETS: WalletOption[] = [
  { id: 'metamask', name: 'MetaMask', subtitle: 'Browser Extension', rdnsMatch: ['io.metamask'] },
  { id: 'rabby', name: 'Rabby Wallet', subtitle: 'EVM Security', rdnsMatch: ['io.rabby'] },
  { id: 'coinbase', name: 'Coinbase Wallet', subtitle: 'Smart Wallet', rdnsMatch: ['com.coinbase.wallet'] },
  { id: 'rainbow', name: 'Rainbow', subtitle: 'Browser Extension', rdnsMatch: ['me.rainbow'] },
  { id: 'phantom', name: 'Phantom', subtitle: 'Multi-Chain EVM', rdnsMatch: ['app.phantom'] },
  { id: 'okx', name: 'OKX Wallet', subtitle: 'Browser Extension', rdnsMatch: ['com.okex.wallet'] },
  { id: 'trust', name: 'Trust Wallet', subtitle: 'Mobile & Ext', rdnsMatch: ['com.trustwallet.app'] },
  { id: 'walletconnect', name: 'WalletConnect', subtitle: 'QR · 300+ Wallets', rdnsMatch: [] },
];

export function listenEip6963(onFound: (detail: DiscoveredProvider) => void): () => void {
  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<DiscoveredProvider>;
    if (customEvent.detail?.provider && customEvent.detail?.info) {
      onFound(customEvent.detail);
    }
  };
  window.addEventListener('eip6963:announceProvider', handler);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  return () => window.removeEventListener('eip6963:announceProvider', handler);
}

export async function connectEvmProvider(provider: EIP1193Provider): Promise<{
  address: Address;
  chainId: number;
  walletClient: ReturnType<typeof createWalletClient>;
}> {
  const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as Address[];
  if (!accounts || accounts.length === 0) {
    throw new Error('No accounts returned by wallet.');
  }

  let chainHex = (await provider.request({ method: 'eth_chainId' })) as string;
  let chainId = Number.parseInt(chainHex, 16);

  // Prompt switch to Ethereum Sepolia (11155111 = 0xaa36a7)
  if (chainId !== sepolia.id) {
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0xaa36a7' }],
      });
      chainHex = (await provider.request({ method: 'eth_chainId' })) as string;
      chainId = Number.parseInt(chainHex, 16);
    } catch {
      // User declined chain switch; still return connected state so UI can prompt switch
    }
  }

  const walletClient = createWalletClient({
    account: accounts[0],
    chain: sepolia,
    transport: custom(provider),
  });

  return { address: accounts[0], chainId, walletClient };
}
