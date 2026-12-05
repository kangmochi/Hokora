import type { Address } from 'viem';

const Q96_MASK = (1n << 96n) - 1n;
const MAX_UINT128 = (1n << 128n) - 1n;

export type ClaimBidInput = {
  pod: Address;
  cca: Address;
  allowed: boolean;
  askPrice: bigint;
  bid: {
    owner: Address;
    amountQ96: bigint;
    maxPrice: bigint;
    startBlock: bigint;
    exitedBlock: bigint;
  };
  podExited: boolean;
  startBlock: bigint;
  endBlock: bigint;
  currentBlock: bigint;
};

/// Returns null when the claim is safe to buy, otherwise a short rejection reason.
export function validateClaimBid(input: ClaimBidInput): string | null {
  if (!input.allowed) return 'cca not allowlisted';
  if (input.bid.owner.toLowerCase() !== input.pod.toLowerCase()) return 'bid owner is not the pod';

  const amount = input.bid.amountQ96 >> 96n;
  if (amount === 0n || amount > MAX_UINT128 || (input.bid.amountQ96 & Q96_MASK) !== 0n) {
    return 'invalid bid amount';
  }
  if (input.askPrice > amount) return 'ask exceeds bid amount';
  if (input.bid.maxPrice === 0n) return 'invalid max price';
  if (input.bid.exitedBlock !== 0n) return 'bid already exited';
  if (input.podExited) return 'pod already exited';
  if (input.bid.startBlock < input.startBlock || input.bid.startBlock >= input.endBlock) {
    return 'bid start outside auction';
  }
  if (input.currentBlock < input.startBlock || input.currentBlock >= input.endBlock) {
    return 'auction not open';
  }
  return null;
}
