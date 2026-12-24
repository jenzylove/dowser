import { encodeAbiParameters, keccak256, parseAbi, type Address, type PublicClient, type WalletClient } from 'viem';

// Deposit HYPE: the vault buys exact shares of its current round through Montra's zap, one route per coin,
// and mints DOWSER on the shares that arrive. Unspent HYPE comes straight back. The whole call is simulated
// first, so a refusal shows before the wallet asks for anything.

export const VAULT = '0xd0a2114F6A382d2150eC343470f6C4588029dA90' as Address;
const WHYPE = '0xbA876237B0F021A6c6D852d6c26E107997cC5E81';
const POOL_MANAGER = '0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1' as Address;
const LAUNCH_HOOK = '0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC' as Address;
const NATIVE = '0x0000000000000000000000000000000000000000' as Address;
const E18 = 10n ** 18n;

const abi = parseAbi([
  'struct ZapKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Buy { address composite; uint256 shares; ZapKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }',
  'function depositHype(Buy b, uint256 minVaultOut, address to) payable returns (uint256 vaultOut)',
  'function current() view returns (address)',
  'function previewDeposit(uint256 compositeShares) view returns (uint256)',
  'function assets() view returns (address[])',
  'function previewMint(uint256 shares) view returns (uint256[])',
  'function extsload(bytes32[] slots) view returns (bytes32[])',
  'struct Sell { address composite; uint256 shares; uint256 skipMask; uint256[] minAssets; ZapKey[][] routes; uint256[] minOut; address to; uint256 deadline; }',
  'function zapOut(Sell s) returns (uint256[] amounts, uint256[] out)',
  'function withdraw(uint256 vaultShares, address to) returns (address round, uint256 sharesOut)',
  'function previewRedeem(uint256 shares) view returns (uint256[])',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
]);
/** Montra's composite zap: buys a composite with HYPE, or sells one back into HYPE. */
export const ZAP = '0x8D92c4691A737840C7555Fc00FbbB84df5190490' as Address;

// Montra's own composites the vault rests in each trade in a plain 0.3% HYPE pool. Launch coins trade in their launch pool.
const BASKETS = [
  '0x78688be7f30a2c57614ea3ac62ad48bcc8c69806', // Bedrock
  '0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4', // Elon
  '0xc76051ec06d24f434d8cca2929c90af32fee3a66', // Megacap
  '0x78dcc3cd151357faf207bdc126bef46ef5d01df1', // Compute
];
const keyOf = (token: Address) =>
  BASKETS.includes(token.toLowerCase())
    ? { currency0: NATIVE, currency1: token, fee: 3000, tickSpacing: 60, hooks: NATIVE }
    : { currency0: NATIVE, currency1: token, fee: 8388608, tickSpacing: 200, hooks: LAUNCH_HOOK };

function slotOf(token: Address): `0x${string}` {
  const k = keyOf(token);
  const id = keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  );
  return keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [id, 6n]));
}

/** HYPE a token amount costs at spot, from the pool's sqrt price (HYPE is currency0). */
const hypeFor = (tokens: bigint, sqrtP: bigint) => (tokens * (1n << 192n)) / (sqrtP * sqrtP);

export async function planDeposit(pub: PublicClient, to: Address, value: bigint) {
  const composite = await pub.readContract({ address: VAULT, abi, functionName: 'current' });
  const assets = await pub.readContract({ address: composite, abi, functionName: 'assets' });
  const perShare = await pub.readContract({ address: composite, abi, functionName: 'previewMint', args: [E18] });
  const coins = assets.filter((a) => a.toLowerCase() !== WHYPE.toLowerCase());
  const words = coins.length
    ? await pub.readContract({ address: POOL_MANAGER, abi, functionName: 'extsload', args: [coins.map(slotOf)] })
    : [];
  const sqrt = new Map(coins.map((c, i) => [c.toLowerCase(), BigInt(words[i]) & ((1n << 160n) - 1n)]));

  // HYPE for one whole share at spot
  const costs = assets.map((a, i) => (a.toLowerCase() === WHYPE.toLowerCase() ? perShare[i] : hypeFor(perShare[i], sqrt.get(a.toLowerCase())!)));
  const perShareCost = costs.reduce((x, y) => x + y, 0n);
  // leave room for pool fees and a small move: 94% of the HYPE buys shares at spot
  const shares = (value * 94n * E18) / 100n / perShareCost;
  if (shares === 0n) throw new Error('amount too small');
  const maxSpend = costs.map((c) => (c * shares * 106n) / 100n / E18 + 1n);
  const routes = assets.map((a) => (a.toLowerCase() === WHYPE.toLowerCase() ? [] : [keyOf(a)]));
  const minOut = ((await pub.readContract({ address: VAULT, abi, functionName: 'previewDeposit', args: [shares] })) * 99n) / 100n;
  const buy = { composite, shares, routes, maxSpend, to: VAULT, deadline: BigInt(Math.floor(Date.now() / 1000) + 300) };
  return { buy, minOut, to, value };
}

export async function buyWithHype(w: WalletClient, pub: PublicClient, to: Address, value: bigint): Promise<`0x${string}`> {
  const p = await planDeposit(pub, to, value);
  const { request } = await pub.simulateContract({
    address: VAULT,
    abi,
    functionName: 'depositHype',
    args: [p.buy, p.minOut, to],
    value,
    account: w.account ?? to,
    chain: w.chain,
  });
  return w.writeContract(request);
}

// Take out as HYPE: the vault hands over the holder's shares of its composite, and Montra's zap redeems them
// and sells every part for HYPE in one call. Three confirmations: take the shares, allow the zap, sell.

/** Shares of the vault's composite already sitting in a wallet, from a take out that stopped half way. */
export async function waitingShares(pub: PublicClient, me: Address): Promise<{ composite: Address; shares: bigint }> {
  const composite = await pub.readContract({ address: VAULT, abi, functionName: 'current' });
  const shares = await pub.readContract({ address: composite, abi, functionName: 'balanceOf', args: [me] });
  return { composite, shares };
}

export async function planExit(pub: PublicClient, composite: Address, shares: bigint, to: Address) {
  const assets = await pub.readContract({ address: composite, abi, functionName: 'assets' });
  const amounts = await pub.readContract({ address: composite, abi, functionName: 'previewRedeem', args: [shares] });
  const coins = assets.filter((a) => a.toLowerCase() !== WHYPE.toLowerCase());
  const words = coins.length ? await pub.readContract({ address: POOL_MANAGER, abi, functionName: 'extsload', args: [coins.map(slotOf)] }) : [];
  const sqrt = new Map(coins.map((c, i) => [c.toLowerCase(), BigInt(words[i]) & ((1n << 160n) - 1n)]));
  const cash = (a: Address) => a.toLowerCase() === WHYPE.toLowerCase();
  return {
    composite,
    shares,
    skipMask: 0n,
    minAssets: assets.map(() => 0n),
    routes: assets.map((a) => (cash(a) ? [] : [keyOf(a)])),
    // cash unwraps one for one; every other part must fetch at least 90% of what spot says
    minOut: assets.map((a, i) => (cash(a) ? amounts[i] : (hypeFor(amounts[i], sqrt.get(a.toLowerCase())!) * 90n) / 100n)),
    to,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
  };
}

/**
 * Burns `vaultShares` of DOWSER for shares of the vault's composite, then sells those through Montra's zap.
 * With zero `vaultShares` it only finishes a sale that stopped half way. `step` reports which confirmation is up.
 */
export async function takeOutAsHype(w: WalletClient, pub: PublicClient, me: Address, vaultShares: bigint, step: (n: 1 | 2 | 3) => void): Promise<`0x${string}`> {
  const account = w.account ?? me;
  let composite = await pub.readContract({ address: VAULT, abi, functionName: 'current' });
  if (vaultShares > 0n) {
    step(1);
    const sim = await pub.simulateContract({ address: VAULT, abi, functionName: 'withdraw', args: [vaultShares, me], account, chain: w.chain });
    composite = sim.result[0];
    await pub.waitForTransactionReceipt({ hash: await w.writeContract(sim.request) });
  }
  const shares = await pub.readContract({ address: composite, abi, functionName: 'balanceOf', args: [me] });
  if (shares === 0n) throw new Error('nothing to take out');
  if ((await pub.readContract({ address: composite, abi, functionName: 'allowance', args: [me, ZAP] })) < shares) {
    step(2);
    const ok = await pub.simulateContract({ address: composite, abi, functionName: 'approve', args: [ZAP, shares], account, chain: w.chain });
    await pub.waitForTransactionReceipt({ hash: await w.writeContract(ok.request) });
  }
  step(3);
  const sell = await planExit(pub, composite, shares, me);
  const out = await pub.simulateContract({ address: ZAP, abi, functionName: 'zapOut', args: [sell], account, chain: w.chain });
  const hash = await w.writeContract(out.request);
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}
