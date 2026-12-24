// Pure planning of one desk step: the next round's seed, the vault's swaps and the least new shares.
// A round is cash (WHYPE) plus the coins held. A buy turns a slice of cash into one new coin; a sell turns one
// coin back into cash. Every other coin is kept whole and never traded.
import { encodeAbiParameters, getAddress, keccak256, type Address } from "viem";

export const NATIVE = "0x0000000000000000000000000000000000000000" as Address;
export const WHYPE = "0xbA876237B0F021A6c6D852d6c26E107997cC5E81" as Address;
export const LAUNCH_HOOK = "0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC" as Address;
export const DYNAMIC_FEE = 8388608;
export const MAX = (1n << 256n) - 1n;
const Q192 = 1n << 192n;
const E18 = 10n ** 18n;

/** Seed divisor: the first share holds 1/K of what the vault will hold, so a round mints about K shares. */
export const K = 100_000n;
export const MAX_POSITIONS = 5;

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export interface Swap {
  tokenIn: Address;
  tokenOut: Address;
  path: PoolKey[];
  exactOut: boolean;
  amount: bigint;
  limit: bigint;
}

export interface Seed {
  name: string;
  symbol: string;
  assets: Address[];
  units: bigint[];
  paths: PoolKey[][];
}

export interface Step {
  seed: Seed;
  seedValue: bigint; // HYPE the keeper sends for the seed; the desk refunds what is unspent
  swaps: Swap[];
  minNewShares: bigint;
}

export interface Holding {
  asset: Address;
  amount: bigint;
}

/** A coin the vault holds or buys: its pool and its spot price as v4 stores it. */
export interface Coin {
  key: PoolKey;
  sqrtPriceX96: bigint;
}

export function launchKey(token: Address): PoolKey {
  return { currency0: NATIVE, currency1: token, fee: DYNAMIC_FEE, tickSpacing: 200, hooks: LAUNCH_HOOK };
}

/**
 * Where money rests between launches: Bedrock, Montra's own basket, bought in its HYPE pool.
 * Holding it makes every round a composite of a composite.
 */
export const BEDROCK = "0x78688be7F30A2c57614eA3ac62ad48bCc8C69806" as Address;
const restKey = (asset: Address): PoolKey => ({ currency0: NATIVE, currency1: asset, fee: 3000, tickSpacing: 60, hooks: NATIVE });
export interface Reserve {
  asset: Address;
  symbol: string;
  name: string;
  key: PoolKey;
}
/**
 * Montra's own composites with pools deep enough to rest in (24 Dec 2026: 36 to 125 HYPE in each pool).
 * Every other composite on Montra had under 2 HYPE in its pool. Each pool's id was checked against Montra's API.
 */
export const RESERVES: Reserve[] = [
  { asset: BEDROCK, symbol: "BEDROCK", name: "Bedrock", key: restKey(BEDROCK) },
  { asset: getAddress("0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4"), symbol: "ELON", name: "Elon", key: restKey(getAddress("0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4")) },
  { asset: getAddress("0xc76051ec06d24f434d8cca2929c90af32fee3a66"), symbol: "MEGACAP", name: "Megacap", key: restKey(getAddress("0xc76051ec06d24f434d8cca2929c90af32fee3a66")) },
  { asset: getAddress("0x78dcc3cd151357faf207bdc126bef46ef5d01df1"), symbol: "COMPUTE", name: "Compute", key: restKey(getAddress("0x78dcc3cd151357faf207bdc126bef46ef5d01df1")) },
];
/** Bedrock is where resting money starts. */
export const RESERVE = RESERVES[0];
/** The share of resting money (cash plus reserve) the reserve is topped up to. */
export const REST_BPS = 4000n;
export const reserveOf = (a: string) => RESERVES.find((r) => r.asset.toLowerCase() === a.toLowerCase());
export const isReserve = (a: string) => !!reserveOf(a);
/** The pool an asset trades in: a reserve's own pool, else the coin's launch pool. */
export const keyFor = (asset: Address): PoolKey => reserveOf(asset)?.key ?? launchKey(asset);

export function poolId(k: PoolKey): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "address" },
        { type: "address" },
        { type: "uint24" },
        { type: "int24" },
        { type: "address" },
      ],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  );
}

/** Tokens one HYPE buys at spot, for a pool with native HYPE as currency0. */
export function tokensForHype(c: Coin, hype: bigint): bigint {
  if (c.key.currency0 !== NATIVE) throw new Error("only HYPE quoted pools");
  return (hype * c.sqrtPriceX96 * c.sqrtPriceX96) / Q192;
}

/** HYPE a token amount fetches at spot. */
export function hypeForTokens(c: Coin, tokens: bigint): bigint {
  if (c.key.currency0 !== NATIVE) throw new Error("only HYPE quoted pools");
  return (tokens * Q192) / (c.sqrtPriceX96 * c.sqrtPriceX96);
}

/** HYPE per token as a float, for journals and the exit rule. */
export function priceOf(c: Coin): number {
  const p = Number(c.sqrtPriceX96) / 2 ** 96;
  return 1 / (p * p);
}

const lc = (a: string) => a.toLowerCase();

function sortAddr<T extends { asset: Address }>(xs: T[]): T[] {
  return [...xs].sort((a, b) => (BigInt(a.asset) < BigInt(b.asset) ? -1 : 1));
}

function seedOf(round: number, needs: Holding[], coins: Map<string, Coin>): { seed: Seed; seedValue: bigint } {
  const sorted = sortAddr(needs);
  const units = sorted.map((h) => h.amount / K);
  if (units.some((u) => u === 0n)) throw new Error("a holding is too small to seed");
  let value = 0n;
  const paths = sorted.map((h, i) => {
    if (lc(h.asset) === lc(WHYPE)) {
      value += units[i];
      return [];
    }
    const c = coins.get(lc(h.asset));
    if (!c) throw new Error(`no pool for ${h.asset}`);
    value += hypeForTokens(c, units[i]);
    return [c.key];
  });
  return {
    seed: { name: 'Dowser', symbol: `DWSR${round}`, assets: sorted.map((h) => h.asset), units, paths },
    // seed buys pay pool fees and move price a little: send a margin, the desk refunds the rest
    seedValue: (value * 13n) / 10n + 10n ** 12n,
  };
}

function cashOf(h: Holding[]): bigint {
  return h.find((x) => lc(x.asset) === lc(WHYPE))?.amount ?? 0n;
}

/**
 * Buy: spend an equal slot of cash on `token`. The vault unwraps exactly that much WHYPE and buys an exact
 * amount of the coin, `marginBps` under what spot says the slot buys, so fees and a small move still fit.
 */
export function planBuy(args: {
  round: number;
  holdings: Holding[];
  token: Address;
  coins: Map<string, Coin>;
  openPositions: number;
  marginBps?: number;
}): Step & { spend: bigint; tokensOut: bigint } {
  const { round, holdings, token, coins, openPositions } = args;
  const margin = BigInt(args.marginBps ?? 400);
  const free = MAX_POSITIONS - openPositions;
  if (free <= 0) throw new Error("all slots taken");
  if (holdings.some((h) => lc(h.asset) === lc(token))) throw new Error("already held");
  const cash = cashOf(holdings);
  const spend = (cash * 98n) / 100n / BigInt(free);
  const c = coins.get(lc(token));
  if (!c) throw new Error("no pool for the coin");
  const tokensOut = (tokensForHype(c, spend) * (10_000n - margin)) / 10_000n;
  if (tokensOut === 0n) throw new Error("slot too small");

  const needs: Holding[] = holdings.map((h) => (lc(h.asset) === lc(WHYPE) ? { asset: WHYPE, amount: cash - spend } : h));
  needs.push({ asset: token, amount: tokensOut });
  const { seed, seedValue } = seedOf(round, needs, coins);
  const swaps: Swap[] = [
    { tokenIn: WHYPE, tokenOut: NATIVE, path: [], exactOut: false, amount: spend, limit: 0n },
    { tokenIn: NATIVE, tokenOut: token, path: [c.key], exactOut: true, amount: tokensOut, limit: spend },
  ];
  return { seed, seedValue, swaps, minNewShares: (K * E18 * 999n) / 1000n, spend, tokensOut };
}

/**
 * Rest: top the reserve up to `targetBps` of the resting money (cash plus reserve at spot). The vault unwraps
 * the difference and buys an exact amount of the reserve, `marginBps` under what spot says it buys. Coins held
 * are carried whole. Throws when the reserve is already at its share.
 */
export function planRest(args: {
  round: number;
  holdings: Holding[];
  coins: Map<string, Coin>;
  targetBps?: bigint;
  marginBps?: number;
  reserve?: Reserve;
}): Step & { spend: bigint; tokensOut: bigint } {
  const { round, holdings, coins } = args;
  const R = args.reserve ?? RESERVE;
  const target = args.targetBps ?? REST_BPS;
  const margin = BigInt(args.marginBps ?? 150);
  const c = coins.get(lc(R.asset));
  if (!c) throw new Error("no pool for the reserve");
  if (holdings.some((h) => isReserve(h.asset) && lc(h.asset) !== lc(R.asset))) throw new Error("another reserve is held: leave it first");
  const cash = cashOf(holdings);
  const held = holdings.find((h) => lc(h.asset) === lc(R.asset))?.amount ?? 0n;
  const heldValue = hypeForTokens(c, held);
  const want = ((cash + heldValue) * target) / 10_000n;
  if (want <= heldValue) throw new Error("the reserve is at its share");
  const spend = want - heldValue;
  if (spend >= cash) throw new Error("not enough cash");
  const tokensOut = (tokensForHype(c, spend) * (10_000n - margin)) / 10_000n;
  if (tokensOut === 0n) throw new Error("top up too small");

  const needs: Holding[] = holdings.map((h) =>
    lc(h.asset) === lc(WHYPE) ? { asset: WHYPE, amount: cash - spend } : lc(h.asset) === lc(R.asset) ? { asset: h.asset, amount: held + tokensOut } : h,
  );
  if (!needs.some((h) => lc(h.asset) === lc(R.asset))) needs.push({ asset: R.asset, amount: tokensOut });
  const { seed, seedValue } = seedOf(round, needs, coins);
  const swaps: Swap[] = [
    { tokenIn: WHYPE, tokenOut: NATIVE, path: [], exactOut: false, amount: spend, limit: 0n },
    { tokenIn: NATIVE, tokenOut: R.asset, path: [c.key], exactOut: true, amount: tokensOut, limit: spend },
  ];
  return { seed, seedValue, swaps, minNewShares: (K * E18 * 999n) / 1000n, spend, tokensOut };
}

/**
 * Sell: the whole of `token` into HYPE, no less than `floorBps` of what spot says it fetches, then all HYPE
 * wrapped back to cash. The round's cash is set at `expectBps` of the spot proceeds, so a slightly worse fill
 * still leaves the coins kept in step.
 */
export function planSell(args: {
  round: number;
  holdings: Holding[];
  token: Address;
  coins: Map<string, Coin>;
  floorBps?: number;
  expectBps?: number;
}): Step & { leastOut: bigint; spotOut: bigint } {
  const { round, holdings, token, coins } = args;
  const floor = BigInt(args.floorBps ?? 8500);
  const expect = BigInt(args.expectBps ?? 9700);
  const held = holdings.find((h) => lc(h.asset) === lc(token));
  if (!held || held.amount === 0n) throw new Error("not held");
  const c = coins.get(lc(token));
  if (!c) throw new Error("no pool for the coin");
  const spotOut = hypeForTokens(c, held.amount);
  const leastOut = (spotOut * floor) / 10_000n;
  if (leastOut === 0n) throw new Error("nothing to sell");
  const cash = cashOf(holdings);
  const cashNeed = cash + (spotOut * expect) / 10_000n;

  const needs: Holding[] = holdings
    .filter((h) => lc(h.asset) !== lc(token))
    .map((h) => (lc(h.asset) === lc(WHYPE) ? { asset: WHYPE, amount: cashNeed } : h));
  if (!needs.some((h) => lc(h.asset) === lc(WHYPE))) needs.push({ asset: WHYPE, amount: cashNeed });
  const { seed, seedValue } = seedOf(round, needs, coins);
  const swaps: Swap[] = [
    { tokenIn: token, tokenOut: NATIVE, path: [c.key], exactOut: false, amount: MAX, limit: leastOut },
    { tokenIn: NATIVE, tokenOut: WHYPE, path: [], exactOut: false, amount: MAX, limit: 0n },
  ];
  // at the least out, cash binds the mint: shares fall in proportion
  const worst = (K * E18 * (cash + leastOut)) / cashNeed;
  const minNewShares = ((worst < K * E18 ? worst : K * E18) * 999n) / 1000n;
  return { seed, seedValue, swaps, minNewShares, leastOut, spotOut };
}
