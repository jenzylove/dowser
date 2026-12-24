// Pure planning of one desk step: the next round's seed, the vault's swaps and the least new shares.
// A round is cash (WHYPE) plus the coins held. A buy turns a slice of cash into one new coin; a sell turns one
// coin back into cash. Every other coin is kept whole and never traded.
import { encodeAbiParameters, keccak256, type Address } from "viem";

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

/** Montra's zap order for a composite: exact shares, one route and one HYPE cap per part. */
export interface ZapBuy {
  composite: Address;
  shares: bigint;
  routes: PoolKey[][];
  maxSpend: bigint[];
  to: Address;
  deadline: bigint;
}

/** A basket the vault makes inside the roll through Montra's zap, capped by the basket's own pool price. */
export interface Nest {
  buy: ZapBuy;
  value: bigint; // HYPE handed to the zap; what it does not spend comes back
  pool: PoolKey;
}

export interface Step {
  seed: Seed;
  seedValue: bigint; // HYPE the keeper sends for the seed; the desk refunds what is unspent
  swaps: Swap[];
  minNewShares: bigint;
  nest?: Nest;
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
export const RESERVE = {
  asset: BEDROCK,
  symbol: "BEDROCK",
  name: "Bedrock",
  key: { currency0: NATIVE, currency1: BEDROCK, fee: 3000, tickSpacing: 60, hooks: NATIVE } as PoolKey,
};
/** What Bedrock holds besides cash, each with its route from HYPE. Montra quotes MONTRA in KNTQ. */
export const KNTQ = "0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0" as Address;
export const MONTRA = "0x063F7Cc5339f92a5FD7BaF3D22233044FdA1F327" as Address;
const KNTQ_KEY: PoolKey = { currency0: NATIVE, currency1: KNTQ, fee: 3000, tickSpacing: 60, hooks: NATIVE };
const MONTRA_KEY: PoolKey = { currency0: MONTRA, currency1: KNTQ, fee: DYNAMIC_FEE, tickSpacing: 200, hooks: LAUNCH_HOOK };
/** The zap route for one part of the reserve, or undefined when the part is one this bot has no route for. */
export function partRoute(part: string): PoolKey[] | undefined {
  const a = part.toLowerCase();
  if (a === WHYPE.toLowerCase()) return [];
  if (a === KNTQ.toLowerCase()) return [KNTQ_KEY];
  if (a === MONTRA.toLowerCase()) return [KNTQ_KEY, MONTRA_KEY];
  return undefined;
}
/** The reserve pool's fee, in hundredths of a bip: a pool buy pays spot plus this. */
export const RESERVE_FEE = 3000n;
/** The share of resting money (cash plus reserve) the reserve is topped up to. */
export const REST_BPS = 4000n;
export const isReserve = (a: string) => a.toLowerCase() === BEDROCK.toLowerCase();
/** The pool an asset trades in: the reserve's own pool, else the coin's launch pool. */
export const keyFor = (asset: Address): PoolKey => (isReserve(asset) ? RESERVE.key : launchKey(asset));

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
}): Step & { spend: bigint; tokensOut: bigint } {
  const { round, holdings, coins } = args;
  const target = args.targetBps ?? REST_BPS;
  const margin = BigInt(args.marginBps ?? 150);
  const c = coins.get(lc(RESERVE.asset));
  if (!c) throw new Error("no pool for the reserve");
  const cash = cashOf(holdings);
  const held = holdings.find((h) => isReserve(h.asset))?.amount ?? 0n;
  const heldValue = hypeForTokens(c, held);
  const want = ((cash + heldValue) * target) / 10_000n;
  if (want <= heldValue) throw new Error("the reserve is at its share");
  const spend = want - heldValue;
  if (spend >= cash) throw new Error("not enough cash");
  const tokensOut = (tokensForHype(c, spend) * (10_000n - margin)) / 10_000n;
  if (tokensOut === 0n) throw new Error("top up too small");

  const needs: Holding[] = holdings.map((h) =>
    lc(h.asset) === lc(WHYPE) ? { asset: WHYPE, amount: cash - spend } : isReserve(h.asset) ? { asset: h.asset, amount: held + tokensOut } : h,
  );
  if (!needs.some((h) => isReserve(h.asset))) needs.push({ asset: RESERVE.asset, amount: tokensOut });
  const { seed, seedValue } = seedOf(round, needs, coins);
  const swaps: Swap[] = [
    { tokenIn: WHYPE, tokenOut: NATIVE, path: [], exactOut: false, amount: spend, limit: 0n },
    { tokenIn: NATIVE, tokenOut: RESERVE.asset, path: [c.key], exactOut: true, amount: tokensOut, limit: spend },
  ];
  return { seed, seedValue, swaps, minNewShares: (K * E18 * 999n) / 1000n, spend, tokensOut };
}

/** HYPE one whole reserve share costs in its pool right now: spot plus the pool's fee. */
export function poolCostPerShare(c: Coin): bigint {
  return (hypeForTokens(c, E18) * (1_000_000n + RESERVE_FEE)) / 1_000_000n;
}

/**
 * Rest by making the reserve, not buying it: the vault unwraps the same gap planRest would spend and hands it to
 * Montra's zap, which buys the basket's parts and mints exact new shares straight into the vault. `partCost` is
 * the HYPE one whole share costs part by part, as the zap just quoted it; the shares are sized `marginBps` under
 * what the gap makes at that quote, and each part may cost 3% more than quoted before the zap refuses.
 */
export function planRestMint(args: {
  round: number;
  holdings: Holding[];
  coins: Map<string, Coin>;
  vault: Address;
  parts: Address[];
  partCost: bigint[];
  deadline: bigint;
  targetBps?: bigint;
  marginBps?: number;
}): Step & { spend: bigint; tokensOut: bigint; nest: Nest } {
  const { round, holdings, coins, parts, partCost } = args;
  const target = args.targetBps ?? REST_BPS;
  const margin = BigInt(args.marginBps ?? 100);
  const c = coins.get(lc(RESERVE.asset));
  if (!c) throw new Error("no pool for the reserve");
  if (parts.length === 0 || parts.length !== partCost.length) throw new Error("no quote for the reserve's parts");
  const routes = parts.map((p) => {
    const r = partRoute(p);
    if (!r) throw new Error(`no route for ${p}`);
    return r;
  });
  const perShare = partCost.reduce((a, b) => a + b, 0n);
  if (perShare === 0n) throw new Error("no quote for the reserve's parts");
  const cash = cashOf(holdings);
  const held = holdings.find((h) => isReserve(h.asset))?.amount ?? 0n;
  const heldValue = hypeForTokens(c, held);
  const want = ((cash + heldValue) * target) / 10_000n;
  if (want <= heldValue) throw new Error("the reserve is at its share");
  const spend = want - heldValue;
  if (spend >= cash) throw new Error("not enough cash");
  const shares = (((spend * (10_000n - margin)) / 10_000n) * E18) / perShare;
  if (shares === 0n) throw new Error("top up too small");

  const needs: Holding[] = holdings.map((h) =>
    lc(h.asset) === lc(WHYPE) ? { asset: WHYPE, amount: cash - spend } : isReserve(h.asset) ? { asset: h.asset, amount: held + shares } : h,
  );
  if (!needs.some((h) => isReserve(h.asset))) needs.push({ asset: RESERVE.asset, amount: shares });
  const { seed, seedValue } = seedOf(round, needs, coins);
  const nest: Nest = {
    buy: {
      composite: RESERVE.asset,
      shares,
      routes,
      maxSpend: partCost.map((x) => (x * shares * 103n) / 100n / E18 + 1n),
      to: args.vault,
      deadline: args.deadline,
    },
    value: spend,
    pool: RESERVE.key,
  };
  const swaps: Swap[] = [{ tokenIn: WHYPE, tokenOut: NATIVE, path: [], exactOut: false, amount: spend, limit: 0n }];
  return { seed, seedValue, swaps, minNewShares: (K * E18 * 999n) / 1000n, spend, tokensOut: shares, nest };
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
