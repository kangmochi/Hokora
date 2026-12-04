// Hokora Fase A — C2 ALLOWED gate.
// Proves: guard policy install (ADD_TARGET_TO_WHITELIST + REGISTER_FUNCTION) and one ALLOWED
// call through the governed BasicAccount, on an Anvil Sepolia fork, using ONLY default Anvil keys.
//
// Specifically answers the timelock question: does an OWNER-signed + BROADCASTER-submitted
// meta-tx (guardConfigBatchRequestAndApprove) execute INSTANTLY, or queue for
// timeLockPeriodSec (86400s = 24h)?
import { createPublicClient, createWalletClient, http, encodeFunctionData, toHex, keccak256, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import fs from 'node:fs';
import {
  BasicFactory,
  GuardController,
  resolveOfficialNetwork,
  getOfficialBasicMint,
  basicFactorySendGasLimit,
  TxAction,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  MetaTransactionBuilder,
  MetaTransactionSigner,
  buildMetaTxTypedData,
} from '@bloxchain/sdk';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };

const RPC = process.env.ANVIL_RPC ?? 'http://127.0.0.1:8545';
const OWNER_PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'; // anvil #0
const BROADCASTER_PK = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'; // anvil #1

const SEL_DOTHING = '0x60e4742d'; // doThing(uint256)
const SEL_OTHERTHING = '0x00fd1f7d'; // otherThing()

const results = [];
const rec = (name, pass, note = '') => {
  results.push({ name, pass, note });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`);
  if (!pass) process.exitCode = 1;
};

const chain = { ...sepolia, rpcUrls: { default: { http: [RPC] } } };
const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 300 });
const owner = privateKeyToAccount(OWNER_PK);
const broadcaster = privateKeyToAccount(BROADCASTER_PK);
const ownerWallet = createWalletClient({ account: owner, chain, transport: http(RPC) });
const broadcasterWallet = createWalletClient({ account: broadcaster, chain, transport: http(RPC) });

const GUARD_REQ_ABI = [
  { type: 'function', name: 'requestAndApproveExecution', stateMutability: 'nonpayable',
    inputs: [{ name: 'metaTx', type: 'tuple', components: [
      { name: 'txRecord', type: 'tuple', components: [
        { name: 'txId', type: 'uint256' }, { name: 'releaseTime', type: 'uint256' }, { name: 'status', type: 'uint8' },
        { name: 'params', type: 'tuple', components: [
          { name: 'requester', type: 'address' }, { name: 'target', type: 'address' }, { name: 'value', type: 'uint256' },
          { name: 'gasLimit', type: 'uint256' }, { name: 'operationType', type: 'bytes32' },
          { name: 'executionSelector', type: 'bytes4' }, { name: 'executionParams', type: 'bytes' }]},
        { name: 'message', type: 'bytes32' }, { name: 'resultHash', type: 'bytes32' },
        { name: 'payment', type: 'tuple', components: [
          { name: 'recipient', type: 'address' }, { name: 'nativeTokenAmount', type: 'uint256' },
          { name: 'erc20TokenAddress', type: 'address' }, { name: 'erc20TokenAmount', type: 'uint256' }]}]},
      { name: 'params', type: 'tuple', components: [
        { name: 'chainId', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
        { name: 'handlerContract', type: 'address' }, { name: 'handlerSelector', type: 'bytes4' },
        { name: 'action', type: 'uint8' }, { name: 'deadline', type: 'uint256' },
        { name: 'maxGasPrice', type: 'uint256' }, { name: 'signer', type: 'address' }]},
      { name: 'message', type: 'bytes32' }, { name: 'signature', type: 'bytes' }, { name: 'data', type: 'bytes' }]}],
    outputs: [] },
];

const GUARD_SCHEMA_ABI = [
  {
    type: 'function',
    name: 'getFunctionSchema',
    stateMutability: 'view',
    inputs: [{ name: 'functionSelector', type: 'bytes4' }],
    outputs: [{
      type: 'tuple',
      components: [
        { name: 'functionSignature', type: 'string' },
        { name: 'functionSelector', type: 'bytes4' },
        { name: 'operationType', type: 'bytes32' },
        { name: 'operationName', type: 'string' },
        { name: 'supportedActionsBitmap', type: 'uint8' },
        { name: 'enforceHandlerRelations', type: 'bool' },
        { name: 'isProtected', type: 'bool' },
        { name: 'isGrantRevocable', type: 'bool' },
        { name: 'handlerForSelectors', type: 'bytes4[]' },
      ],
    }],
  },
];

const GUARD_CONFIG_ABI = [
  {
    type: 'function',
    name: 'guardConfigBatchRequestAndApprove',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'metaTx', type: 'tuple', components: [
      { name: 'txRecord', type: 'tuple', components: [
        { name: 'txId', type: 'uint256' }, { name: 'releaseTime', type: 'uint256' }, { name: 'status', type: 'uint8' },
        { name: 'params', type: 'tuple', components: [
          { name: 'requester', type: 'address' }, { name: 'target', type: 'address' }, { name: 'value', type: 'uint256' },
          { name: 'gasLimit', type: 'uint256' }, { name: 'operationType', type: 'bytes32' },
          { name: 'executionSelector', type: 'bytes4' }, { name: 'executionParams', type: 'bytes' },
        ]},
        { name: 'message', type: 'bytes32' }, { name: 'resultHash', type: 'bytes32' },
        { name: 'payment', type: 'tuple', components: [
          { name: 'recipient', type: 'address' }, { name: 'nativeTokenAmount', type: 'uint256' },
          { name: 'erc20TokenAddress', type: 'address' }, { name: 'erc20TokenAmount', type: 'uint256' },
        ]},
      ]},
      { name: 'params', type: 'tuple', components: [
        { name: 'chainId', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
        { name: 'handlerContract', type: 'address' }, { name: 'handlerSelector', type: 'bytes4' },
        { name: 'action', type: 'uint8' }, { name: 'deadline', type: 'uint256' },
        { name: 'maxGasPrice', type: 'uint256' }, { name: 'signer', type: 'address' },
      ]},
      { name: 'message', type: 'bytes32' }, { name: 'signature', type: 'bytes' }, { name: 'data', type: 'bytes' },
    ]}],
    outputs: [],
  },
];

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

async function callRaw(to, data, account) {
  try {
    await publicClient.call({ account, to, data });
    return { ok: true, detail: 'returned' };
  } catch (e) {
    const d = e.data ?? e.cause?.data;
    const sel = typeof d === 'string' ? d.slice(0, 10) : null;
    return { ok: false, detail: sel ? `revert ${sel}` : (e.shortMessage ?? e.message).split('\n')[0] };
  }
}

async function main() {
  console.log('== 0. environment');
  const chainId = await publicClient.getChainId();
  rec('anvil sepolia fork', chainId === 11155111, `chainId=${chainId}`);
  const network = resolveOfficialNetwork(official, chainId);
  const { factory: factoryAddress } = getOfficialBasicMint(network);

  console.log('\n== 1. governed account');
  const factory = new BasicFactory(publicClient, ownerWallet, factoryAddress, chain, basicFactorySendGasLimit(network));
  const predicted = await factory.predictClone({ deployer: owner.address, initialOwner: owner.address, index: 0n });
  console.log(`  account ${predicted}`);
  let code = await publicClient.getCode({ address: predicted });
  if (!code || code === '0x') {
    const tx = await factory.cloneBloxDeterministic(
      { initialOwner: owner.address, broadcaster: broadcaster.address, recovery: owner.address, timeLockPeriodSec: 86400n, index: 0n },
      { from: owner.address },
    );
    await publicClient.waitForTransactionReceipt({ hash: tx.hash ?? tx });
    code = await publicClient.getCode({ address: predicted });
  }
  rec('account deployed', !!code && code !== '0x');
  if (!code || code === '0x') return;

  const guard = new GuardController(publicClient, ownerWallet, predicted, chain);
  const tl = await guard.getTimeLockPeriodSec().catch(() => null);
  console.log(`  timeLockPeriodSec = ${tl}`);
  const block0 = await publicClient.getBlock();
  console.log(`  block.timestamp  = ${block0.timestamp}`);

  console.log('\n== 2. deploy dummy target');
  const target = (
    await publicClient.waitForTransactionReceipt({
      hash: await ownerWallet.deployContract({
        abi: [],
        bytecode: '0x' + fs.readFileSync(new URL('./target.bin', import.meta.url).pathname, 'utf8').trim().replace(/^0x/, ''),
      }),
    })
  ).contractAddress;
  rec('target deployed', !!target, target);

  console.log('\n== 3. BASELINE (before policy): both selectors blocked');
  const before = await callRaw(
    predicted,
    encodeFunctionData({ abi: GUARD_EXEC_ABI, functionName: 'executeWithTimeLock', args: [target, 0n, SEL_DOTHING, '0x' + '0'.repeat(64), 300000n, '0x' + '0'.repeat(64)] }),
    owner.address,
  );
  rec('allowed-selector call blocked before policy', !before.ok, before.detail);

  console.log('\n== 4. guard policy via OWNER-signed / BROADCASTER-submitted meta-tx');
  // Build the batch: whitelist target for the selector, then register the function.
  const definitionsAddress = official.catalog.contracts.GuardControllerDefinitions.address;
  const schema = await publicClient.readContract({
    address: predicted,
    abi: GUARD_SCHEMA_ABI,
    functionName: 'getFunctionSchema',
    args: [GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR],
    account: owner.address,
  });
  console.log(`  schema for c696bdee: op=${schema.operationName} enforceHandlerRelations=${schema.enforceHandlerRelations}`);
  console.log(`  handlerForSelectors=${JSON.stringify(schema.handlerForSelectors).slice(0, 200)}`);
  const { encodeAddTargetToWhitelist, encodeRegisterFunction, guardConfigBatchExecutionParams } = await import('@bloxchain/sdk');

  const addTarget = await encodeAddTargetToWhitelist(publicClient, definitionsAddress, SEL_DOTHING, target);
  const register = await encodeRegisterFunction(
    publicClient,
    definitionsAddress,
    'doThing(uint256)',
    'doThing',
    [TxAction.EXECUTE_TIME_DELAY_REQUEST, TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
  );
  // order: register the function schema FIRST, then whitelist its target
  const batchActions = [
    { actionType: 2, data: register }, // REGISTER_FUNCTION
    { actionType: 0, data: addTarget }, // ADD_TARGET_TO_WHITELIST
  ];
  const execParams = await guardConfigBatchExecutionParams(publicClient, definitionsAddress, batchActions);
  console.log(`  batch encoded: ${execParams.slice(0, 20)}… (${(execParams.length - 2) / 2} bytes)`);

  const chainTime = (await publicClient.getBlock()).timestamp;
  const handlerSelector = GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR;
  // nonce MUST be read from the account (getSignerNonce) — passing 0 reverts InvalidNonce
  let signerNonce = 0n;
  try {
    signerNonce = await publicClient.readContract({
      address: predicted,
      abi: [{ type: 'function', name: 'getSignerNonce', stateMutability: 'view', inputs: [{ name: 'signer', type: 'address' }], outputs: [{ type: 'uint256' }] }],
      functionName: 'getSignerNonce',
      args: [owner.address],
      account: owner.address,
    });
  } catch (e) {
    console.log(`  nonce read failed: ${(e.shortMessage ?? e.message).split('\n')[0]}`);
  }
  console.log(`  signer nonce = ${signerNonce}`);

  const params = MetaTransactionBuilder.createMetaTxParams(
    predicted,
    handlerSelector,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    chainTime + 3600n,
    10n ** 12n,
    owner.address,
    BigInt(chainId),
    signerNonce,
  );
  const txParams = MetaTransactionBuilder.createTxParams(
    owner.address,
    predicted,
    0n,
    5_000_000n,
    '0x' + '0'.repeat(64),
    GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
    execParams,
  );
  const unsigned = { txRecord: { txId: 0n, releaseTime: 0n, status: 0, params: txParams, message: '0x' + '0'.repeat(64), resultHash: '0x' + '0'.repeat(64), payment: { recipient: '0x0000000000000000000000000000000000000000', nativeTokenAmount: 0n, erc20TokenAddress: '0x0000000000000000000000000000000000000000', erc20TokenAmount: 0n } }, params, message: '0x' + '0'.repeat(64), signature: '0x', data: '0x' };

  const typed = buildMetaTxTypedData(unsigned, predicted, chainId);
  const signature = await owner.signTypedData({ domain: typed.domain, types: typed.types, primaryType: typed.primaryType, message: typed.message });
  const signed = { ...unsigned, signature };
  console.log(`  owner signature: ${signature.slice(0, 18)}…`);

  let installInstant = false;
  try {
    const g2 = new GuardController(publicClient, broadcasterWallet, predicted, chain);
    const r = await g2.guardConfigBatchRequestAndApprove(signed, { from: broadcaster.address });
    const h = r.hash ?? r.transactionHash ?? (typeof r === 'string' ? r : null);
    console.log(`  submitted: ${h}`);
    const rc = await publicClient.waitForTransactionReceipt({ hash: h, timeout: 120_000, pollingInterval: 500 });
    installInstant = rc.status === 'success';
    console.log(`  install tx ${rc.transactionHash} status=${rc.status}`);
  } catch (e) {
    const d = e.data ?? e.cause?.data;
    console.log(`  install failed: ${(e.shortMessage ?? e.message).split('\n')[0]}`);
    if (typeof d === 'string') console.log(`  revert data: ${d.slice(0, 74)}`);
    // raw simulation against the same payload to surface the exact custom error
    try {
      await publicClient.call({ account: broadcaster.address, to: predicted, data: encodeFunctionData({ abi: GUARD_CONFIG_ABI, functionName: 'guardConfigBatchRequestAndApprove', args: [signed] }) });
      console.log('  raw simulate: no revert');
    } catch (e2) {
      const d2 = e2.data ?? e2.cause?.data;
      console.log(`  raw simulate revert: ${typeof d2 === 'string' ? d2.slice(0, 74) : (e2.shortMessage ?? e2.message).split('\n')[0]}`);
    }
  }
  rec('policy installed (meta-tx, broadcaster submitted)', installInstant);

  console.log('\n== 5. TIMELOCK ANSWER');
  if (installInstant) {
    const sameBlock = await publicClient.getBlock();
    console.log(`  install landed at block ${sameBlock.number} (timestamp ${sameBlock.timestamp})`);
    console.log(`  delta vs start: ${Number(sameBlock.timestamp) - Number(block0.timestamp)}s`);
  } else {
    console.log('  install did NOT complete in one tx — inspect releaseTime / pending queue');
    const pending = await guard.getPendingTransactions({ from: owner.address }).catch(() => null);
    console.log(`  pendingTransactions = ${JSON.stringify(pending)?.slice(0, 300)}`);
  }

  console.log('\n== 6. ALLOWED path: requestAndApproveExecution of the whitelisted selector');
  // After the policy install the target+selector are whitelisted; the owner can now execute it
  // through the account immediately (meta-tx, no timelock queue).
  const SEL_REQAPPROVE = GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR;
  const nonce2 = await publicClient.readContract({
    address: predicted,
    abi: [{ type: 'function', name: 'getSignerNonce', stateMutability: 'view', inputs: [{ name: 'signer', type: 'address' }], outputs: [{ type: 'uint256' }] }],
    functionName: 'getSignerNonce',
    args: [owner.address],
    account: owner.address,
  });
  const p2 = MetaTransactionBuilder.createMetaTxParams(
    predicted, SEL_REQAPPROVE, TxAction.SIGN_META_REQUEST_AND_APPROVE,
    (await publicClient.getBlock()).timestamp + 3600n, 10n ** 12n, owner.address, BigInt(chainId), nonce2,
  );
  const tp2 = MetaTransactionBuilder.createTxParams(
    owner.address, target, 0n, 500_000n, '0x' + '0'.repeat(64),
    SEL_DOTHING, '0x' + '0'.repeat(63) + '7',
  );
  const u2 = {
    txRecord: { txId: 0n, releaseTime: 0n, status: 0, params: tp2, message: '0x' + '0'.repeat(64), resultHash: '0x' + '0'.repeat(64),
      payment: { recipient: '0x0000000000000000000000000000000000000000', nativeTokenAmount: 0n, erc20TokenAddress: '0x0000000000000000000000000000000000000000', erc20TokenAmount: 0n } },
    params: p2, message: '0x' + '0'.repeat(64), signature: '0x', data: '0x',
  };
  const td2 = buildMetaTxTypedData(u2, predicted, chainId);
  const sig2 = await owner.signTypedData({ domain: td2.domain, types: td2.types, primaryType: td2.primaryType, message: td2.message });
  const signed2 = { ...u2, signature: sig2 };

  // simulate first so a revert is attributable
  const sim = await callRaw(predicted, encodeFunctionData({ abi: GUARD_REQ_ABI, functionName: 'requestAndApproveExecution', args: [signed2] }), broadcaster.address);
  console.log(`  simulate allowed exec: ${sim.ok ? 'no revert' : sim.detail}`);
  rec('allowed execution passes guard validation', sim.ok, sim.detail);

  console.log('\n== 7. REJECTED still blocked after policy');
  const nonce3 = await publicClient.readContract({
    address: predicted,
    abi: [{ type: 'function', name: 'getSignerNonce', stateMutability: 'view', inputs: [{ name: 'signer', type: 'address' }], outputs: [{ type: 'uint256' }] }],
    functionName: 'getSignerNonce',
    args: [owner.address], account: owner.address,
  });
  const p3 = MetaTransactionBuilder.createMetaTxParams(
    predicted, SEL_REQAPPROVE, TxAction.SIGN_META_REQUEST_AND_APPROVE,
    (await publicClient.getBlock()).timestamp + 3600n, 10n ** 12n, owner.address, BigInt(chainId), nonce3,
  );
  const tp3 = MetaTransactionBuilder.createTxParams(
    owner.address, target, 0n, 500_000n, '0x' + '0'.repeat(64),
    SEL_OTHERTHING, '0x',
  );
  const u3 = { ...u2, txRecord: { ...u2.txRecord, params: tp3 }, params: p3, signature: '0x' };
  const td3 = buildMetaTxTypedData(u3, predicted, chainId);
  const sig3 = await owner.signTypedData({ domain: td3.domain, types: td3.types, primaryType: td3.primaryType, message: td3.message });
  const sim3 = await callRaw(predicted, encodeFunctionData({ abi: GUARD_REQ_ABI, functionName: 'requestAndApproveExecution', args: [{ ...u3, signature: sig3 }] }), broadcaster.address);
  console.log(`  simulate blocked exec: ${sim3.ok ? 'NO REVERT (bad)' : sim3.detail}`);
  rec('non-whitelisted selector still rejected', !sim3.ok, sim3.detail);

  fs.writeFileSync(
    new URL('./c2-allowed-results.json', import.meta.url),
    JSON.stringify({ at: new Date().toISOString(), account: predicted, target, timeLockPeriodSec: String(tl), installInstant, results }, null, 2),
  );
  console.log('\n== summary');
  console.log(`  ${results.filter((r) => r.pass).length}/${results.length} checks passed`);
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exitCode = 1;
});
