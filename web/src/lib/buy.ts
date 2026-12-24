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
]);

const BEDROCK = '0x78688be7F30A2c57614eA3ac62ad48bCc8C69806';
// Bedrock, Montra's own basket, trades in a plain 0.3% HYPE pool. Launch coins trade in their launch pool.
const keyOf = (token: Address) =>
  token.toLowerCase() === BEDROCK.toLowerCase()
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
