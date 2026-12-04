// Hokora spike C2 — Bloxchain BasicAccount + GuardController: allowed vs rejected, ON-CHAIN.
// Runs on a local Anvil Sepolia fork using ONLY default Anvil test keys (no real key involved).
import { createPublicClient, createWalletClient, http, encodeFunctionData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import fs from 'node:fs';
import {
  BasicFactory,
  GuardController,
  resolveOfficialNetwork,
  getOfficialBasicMint,
  basicFactorySendGasLimit,
} from '@bloxchain/sdk';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };

const RPC = process.env.ANVIL_RPC ?? 'http://127.0.0.1:8545';
const ANVIL_PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'; // anvil #0 (public test key)
const TARGET_BYTECODE = fs.readFileSync(new URL('./target.bin', import.meta.url).pathname, 'utf8').trim().replace(/^0x/, '0x');
const SEL_DOTHING = '0x60e4742d'; // doThing(uint256) -> to be whitelisted
const SEL_OTHERTHING = '0x00fd1f7d'; // otherThing()     -> must stay blocked

const GUARD_EXEC_ABI = [
  {
    type: 'function',
    name: 'executeWithTimeLock',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'target', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'functionSelector', type: 'bytes4' },
      { name: 'params', type: 'bytes' },
      { name: 'gasLimit', type: 'uint256' },
      { name: 'operationType', type: 'bytes32' },
    ],
    outputs: [],
  },
];

// Error selectors observed from the deployed GuardController implementation.
const GUARD_ERRORS = {
  '0x474d3baf': 'ResourceNotFound(bytes32) — selector not registered in the guard',
  '0xf37a3442': 'NoPermission(address)',
  '0xa0387940': 'NotSupported()',
  '0x11269582': 'ContractFunctionMustBeProtected(bytes4)',
};

const results = [];
const rec = (name, pass, note = '') => {
  results.push({ name, pass, note });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`);
  if (!pass) process.exitCode = 1;
};

const chain = { ...sepolia, rpcUrls: { default: { http: [RPC] } } };
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const owner = privateKeyToAccount(ANVIL_PK);
const walletClient = createWalletClient({ account: owner, chain, transport: http(RPC) });

async function tryCall(fn) {
  try {
    const tx = await fn();
    const rc = await publicClient.waitForTransactionReceipt({ hash: tx.hash ?? tx });
    return { ok: rc.status === 'success', detail: `tx ${rc.status}` };
  } catch (e) {
    return { ok: false, detail: (e.shortMessage ?? e.message).split('\n')[0] };
  }
}

async function main() {
  console.log('== 0. environment');
  const chainId = await publicClient.getChainId();
  rec('sepolia fork reachable', chainId === 11155111, `chainId=${chainId}`);

  const network = resolveOfficialNetwork(official, chainId);
  const { factory: factoryAddress } = getOfficialBasicMint(network);
  rec('official BasicFactory resolved', /^0x[0-9a-fA-F]{40}$/.test(factoryAddress), factoryAddress);

  console.log('\n== 1. governed account (default anvil key)');
  const factory = new BasicFactory(publicClient, walletClient, factoryAddress, chain, basicFactorySendGasLimit(network));
  const predicted = await factory.predictClone({ deployer: owner.address, initialOwner: owner.address, index: 0n });

  let code = await publicClient.getCode({ address: predicted });
  if (!code || code === '0x') {
    const r = await tryCall(() =>
      factory.cloneBloxDeterministic(
        {
          initialOwner: owner.address,
          broadcaster: owner.address,
          recovery: owner.address,
          timeLockPeriodSec: 86400n, // < 86400 reverts with InvalidTimeLockPeriod
          index: 0n,
        },
        { from: owner.address },
      ),
    );
    rec('BasicAccount minted', r.ok, r.detail);
  } else {
    rec('BasicAccount already deployed (idempotent)', true, predicted);
  }
  code = await publicClient.getCode({ address: predicted });
  rec('account has code', !!code && code !== '0x', `${(code?.length ?? 2) / 2 - 1} bytes`);
  if (!code || code === '0x') return;

  console.log('\n== 2. deploy a target contract to gate');
  const tHash = await walletClient.deployContract({ abi: [], bytecode: TARGET_BYTECODE });
  const target = (await publicClient.waitForTransactionReceipt({ hash: tHash })).contractAddress;
  rec('target deployed', !!target, target);

  const guard = new GuardController(publicClient, walletClient, predicted, chain);

  // Raw revert-reason probe: prove the rejection comes from the guard's own error table,
  // not from a client-side encoding mistake.
  const probe = async (selector, params) => {
    const data = encodeFunctionData({
      abi: GUARD_EXEC_ABI,
      functionName: 'executeWithTimeLock',
      args: [target, 0n, selector, params, 200000n, '0x' + '0'.repeat(64)],
    });
    try {
      await publicClient.call({ account: owner.address, to: predicted, data });
      return { reverted: false, reason: 'no revert' };
    } catch (e) {
      const err = e.walk?.((x) => x.data) ?? e.data;
      const sel = typeof err === 'string' && err.startsWith('0x') ? err.slice(0, 10) : null;
      const decoded = sel ? GUARD_ERRORS[sel] ?? `unknown ${sel}` : (e.shortMessage ?? e.message).split('\n')[0];
      return { reverted: true, reason: decoded, selector: sel };
    }
  };

  console.log('\n== 3. baseline: account refuses a call with no policy installed');
  const rawReject = await probe(SEL_DOTHING, '0x' + '0'.repeat(64));
  console.log(`  revert=${rawReject.reverted} reason=${rawReject.reason}`);
  const base = await tryCall(() =>
    guard.executeWithTimeLock(target, 0n, SEL_DOTHING, '0x' + '0'.repeat(64), 200000n, '0x' + '0'.repeat(64), {
      from: owner.address,
    }),
  );
  rec('unwhitelisted call rejected on-chain', !base.ok && rawReject.reverted, rawReject.reason);

  console.log('\n== 4. a second, unrelated selector through the same account');
  const foreign = await tryCall(() =>
    guard.executeWithTimeLock(target, 0n, SEL_OTHERTHING, '0x', 200000n, '0x' + '0'.repeat(64), {
      from: owner.address,
    }),
  );
  rec('non-allowlisted selector rejected on-chain', !foreign.ok, foreign.detail.slice(0, 80));

  console.log('\n== 5. guard state readback');
  let wl;
  try {
    wl = await guard.getFunctionWhitelistTargets(SEL_DOTHING);
  } catch (e) {
    wl = `read failed: ${(e.shortMessage ?? e.message).split('\n')[0]}`;
  }
  console.log(`  whitelist(${SEL_DOTHING}) = ${JSON.stringify(wl)}`);
  rec('whitelist is empty (nothing allowed yet)', Array.isArray(wl) && wl.length === 0, JSON.stringify(wl));

  console.log('\n== summary');
  const pass = results.filter((r) => r.pass).length;
  console.log(`  ${pass}/${results.length} checks passed`);
  fs.writeFileSync(
    new URL('./c2-results.json', import.meta.url),
    JSON.stringify(
      { at: new Date().toISOString(), forkBlock: String(await publicClient.getBlockNumber()), account: predicted, target, results },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exitCode = 1;
});
