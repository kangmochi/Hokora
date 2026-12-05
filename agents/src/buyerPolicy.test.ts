import test from 'node:test';
import assert from 'node:assert/strict';
import { validateClaimBid, type ClaimBidInput } from './buyerPolicy.ts';

const pod = '0x0000000000000000000000000000000000000001' as const;
const cca = '0x0000000000000000000000000000000000000002' as const;
const Q96 = 1n << 96n;

function validInput(): ClaimBidInput {
  return {
    pod,
    cca,
    allowed: true,
    askPrice: 5n,
    bid: {
      owner: pod,
      amountQ96: 10n * Q96,
      maxPrice: 1_100n * Q96,
      startBlock: 100n,
      exitedBlock: 0n,
    },
    podExited: false,
    startBlock: 100n,
    endBlock: 200n,
    currentBlock: 150n,
  };
}

test('accepts a valid allowlisted bid during the auction', () => {
  assert.equal(validateClaimBid(validInput()), null);
});

test('rejects a CCA that is not allowlisted by the registry', () => {
  assert.equal(validateClaimBid({ ...validInput(), allowed: false }), 'cca not allowlisted');
});

test('rejects a bid not owned by the pod', () => {
  const input = validInput();
  input.bid.owner = '0x0000000000000000000000000000000000000003';
  assert.equal(validateClaimBid(input), 'bid owner is not the pod');
});

test('rejects a zero bid amount', () => {
  const input = validInput();
  input.bid.amountQ96 = 0n;
  assert.equal(validateClaimBid(input), 'invalid bid amount');
});

test('rejects an amount with fractional Q96 dust', () => {
  const input = validInput();
  input.bid.amountQ96 += 1n;
  assert.equal(validateClaimBid(input), 'invalid bid amount');
});

test('rejects an amount larger than uint128', () => {
  const input = validInput();
  input.bid.amountQ96 = (1n << 128n) * Q96;
  assert.equal(validateClaimBid(input), 'invalid bid amount');
});

test('rejects an ask price above the bid amount', () => {
  const input = validInput();
  input.askPrice = 11n;
  assert.equal(validateClaimBid(input), 'ask exceeds bid amount');
});

test('accepts an ask price equal to the bid amount', () => {
  const input = validInput();
  input.askPrice = 10n;
  assert.equal(validateClaimBid(input), null);
});

test('rejects a bid starting at or after the auction end', () => {
  const input = validInput();
  input.bid.startBlock = 200n;
  assert.equal(validateClaimBid(input), 'bid start outside auction');
});

test('compares bid owner and pod case-insensitively', () => {
  const input = validInput();
  input.pod = '0xAAbbCCddeeff0011223344556677889900aAbBcC';
  input.bid.owner = '0xaabbccddeeff0011223344556677889900aabbcc';
  assert.equal(validateClaimBid(input), null);
});

test('rejects a zero max price', () => {
  const input = validInput();
  input.bid.maxPrice = 0n;
  assert.equal(validateClaimBid(input), 'invalid max price');
});

test('rejects an exited bid', () => {
  const input = validInput();
  input.bid.exitedBlock = 120n;
  assert.equal(validateClaimBid(input), 'bid already exited');
});

test('rejects an exited pod', () => {
  assert.equal(validateClaimBid({ ...validInput(), podExited: true }), 'pod already exited');
});

test('rejects a bid whose start block is outside the auction', () => {
  const input = validInput();
  input.bid.startBlock = 99n;
  assert.equal(validateClaimBid(input), 'bid start outside auction');
});

test('rejects buying before the auction starts', () => {
  const input = validInput();
  input.currentBlock = 99n;
  assert.equal(validateClaimBid(input), 'auction not open');
});

test('rejects buying at or after the auction ends', () => {
  const input = validInput();
  input.currentBlock = 200n;
  assert.equal(validateClaimBid(input), 'auction not open');
});
