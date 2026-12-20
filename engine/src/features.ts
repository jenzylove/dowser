// Coin features at T, rebuilt only from trades and candles at or before T.

import type { Params } from "./params.ts";
import { HOUR, type Coin, priceAt, upperBound } from "./types.ts";
import type { WalletIndex } from "./wallets.ts";

// Balances below this share of supply count as empty (float dust after a full sell).
const DUST = 1e-12;

// Running per coin state: balances rebuilt from trades, moved forward with advance(T).
export class CoinState {
  i = 0; // next trade to apply
  T = -Infinity;
  bal = new Map<number, number>();
  bought = new Map<number, number>();
  holders = 0;
  holdersAfter: Int32Array;
  private eps: number;

  constructor(readonly coin: Coin) {
    this.holdersAfter = new Int32Array(coin.n);
    this.eps = coin.supply * DUST;
  }

  advance(T: number): void {
    if (T < this.T) throw new Error("CoinState only moves forward");
    const c = this.coin;
    while (this.i < c.n && c.t[this.i] <= T) {
      const k = this.i;
      const w = c.w[k];
      const before = this.bal.get(w) ?? 0;
      const after = before + (c.buy[k] ? c.a[k] : -c.a[k]);
      this.bal.set(w, after);
      if (c.buy[k]) this.bought.set(w, (this.bought.get(w) ?? 0) + c.a[k]);
      const was = before > this.eps;
      const is = after > this.eps;
      if (!was && is) this.holders++;
      else if (was && !is) this.holders--;
      this.holdersAfter[k] = this.holders;
      this.i++;
    }
    this.T = T;
  }

  holdersAt(t: number): number {
    const k = Math.min(upperBound(this.coin.t, t), this.i) - 1;
    return k >= 0 ? this.holdersAfter[k] : 0;
  }

  held(w: number): number {
    const b = this.bal.get(w) ?? 0;
    return b > this.eps ? b : 0;
  }
}

export interface Entry {
  t: number;
  price: number;
  creatorHeld: number; // creator group balance at entry
}

export interface Features {
  address: string;
  symbol: string;
  T: number;
  ageH: number;
  price: number;
  buyers6h: number;
  buyers24h: number;
  holdersAtT: number;
  holderGrowth24h: number;
  creatorSoldFrac: number;
  creatorHeld: number;
  creatorSoldSinceEntry: number;
  top10Share: number;
  finderBuyers: number;
  finderSellers6h: number;
  sniperEarlyShare: number;
  bundleShare: number;
  washShare: number;
  cloneOf: string | null;
  mcapHype: number;
  feeFrac: number; // pool fee per side
  vol24hHype: number;
  drawdownFromPeak: number;
  changeSinceEntry: number;
  volSinceLaunch: number; // HYPE traded since launch
  priceVsFirst: number; // price now over the first trade price
}

// Index range of trades in (from, to].
export function windowRange(c: Coin, from: number, to: number): [number, number] {
  return [upperBound(c.t, from), upperBound(c.t, to)];
}

export function distinctBuyers(c: Coin, from: number, to: number): number {
  const [lo, hi] = windowRange(c, from, to);
  const s = new Set<number>();
  for (let i = lo; i < hi; i++) if (c.buy[i]) s.add(c.w[i]);
  return s.size;
}

export function volume(c: Coin, from: number, to: number): number {
  const [lo, hi] = windowRange(c, from, to);
  let v = 0;
  for (let i = lo; i < hi; i++) v += c.q[i];
  return v;
}

export function mcapAt(c: Coin, T: number): number {
  const p = priceAt(c, T);
  return Number.isNaN(p) ? 0 : p * c.supply;
}

export function normSymbol(s: string): string {
  return s.trim().toUpperCase().replace(/^\$/, "");
}

// Older coin with the same symbol and a bigger market cap at T.
export function cloneOf(c: Coin, T: number, peers: Coin[] | undefined): string | null {
  if (!peers) return null;
  const mine = mcapAt(c, T);
  let best: Coin | null = null;
  for (const o of peers) {
    if (o === c || o.launchedAt >= c.launchedAt || o.launchedAt > T) continue;
    if (normSymbol(o.symbol) !== normSymbol(c.symbol)) continue;
    if (mcapAt(o, T) > mine && (!best || o.launchedAt < best.launchedAt)) best = o;
  }
  return best ? best.symbol : null;
}

// Highest closed hourly close since a time, plus the current price.
export function peakSince(c: Coin, since: number, T: number): number {
  let peak = priceAt(c, T);
  const start = priceAt(c, since);
  if (start > peak || Number.isNaN(peak)) peak = start;
  const lo = upperBound(c.candles.t, since - 1);
  const hi = upperBound(c.candles.t, T - HOUR);
  for (let i = lo; i < hi; i++) if (c.candles.close[i] > peak) peak = c.candles.close[i];
  return peak;
}

export interface FeatureCtx {
  wallets: WalletIndex;
  P: Params;
  peers?: Coin[]; // coins sharing this symbol
  entry?: Entry;
}

export function coinFeatures(st: CoinState, T: number, ctx: FeatureCtx): Features {
  const c = st.coin;
  if (st.T !== T) throw new Error("advance the coin state to T first");
  if (ctx.wallets.T !== T) throw new Error("advance the wallet index to T first");
  const W = ctx.wallets;
  const price = priceAt(c, T);

  const buyers6h = distinctBuyers(c, T - 6 * HOUR, T);
  const buyers24h = distinctBuyers(c, T - 24 * HOUR, T);
  const holdersAtT = st.holders;
  const holderGrowth24h = holdersAtT - st.holdersAt(T - 24 * HOUR);

  // Creator group.
  const group = W.creatorGroup(c.pos, T);
  let gBought = 0;
  let gHeld = 0;
  for (const w of group) {
    gBought += st.bought.get(w) ?? 0;
    gHeld += st.held(w);
  }
  const creatorSoldFrac = gBought > 0 ? Math.max(0, Math.min(1, 1 - gHeld / gBought)) : 0;
  const creatorSoldSinceEntry =
    ctx.entry && ctx.entry.creatorHeld > 0 ? Math.max(0, 1 - gHeld / ctx.entry.creatorHeld) : 0;

  // Top 10 share of what wallets hold. The pool never trades, so it is already excluded.
  const balances: number[] = [];
  let totalHeld = 0;
  let finderBuyers = 0;
  for (const [w] of st.bal) {
    const b = st.held(w);
    if (b <= 0) continue;
    balances.push(b);
    totalHeld += b;
    if (W.isFinder(w)) finderBuyers++;
  }
  balances.sort((x, y) => y - x);
  let top10 = 0;
  for (let k = 0; k < Math.min(10, balances.length); k++) top10 += balances[k];
  const top10Share = totalHeld > 0 ? top10 / totalHeld : 0;

  // Finders who sold more than half of what they had in the last 6 hours
  // (their balance 6 hours ago plus what they bought since).
  const [lo6, hi6] = windowRange(c, T - 6 * HOUR, T);
  const net6 = new Map<number, { b: number; s: number }>();
  for (let i = lo6; i < hi6; i++) {
    const w = c.w[i];
    if (!W.isFinder(w)) continue;
    const r = net6.get(w) ?? { b: 0, s: 0 };
    if (c.buy[i]) r.b += c.a[i];
    else r.s += c.a[i];
    net6.set(w, r);
  }
  let finderSellers6h = 0;
  for (const [w, r] of net6) {
    const had = (st.bal.get(w) ?? 0) + r.s;
    if (had > 0 && r.s > 0.5 * had) finderSellers6h++;
  }

  // Sniper share of first hour buy volume.
  const [loH, hiH] = windowRange(c, -Infinity, Math.min(T, c.launchedAt + HOUR));
  let h1Vol = 0;
  let h1Sniper = 0;
  for (let i = loH; i < hiH; i++) {
    if (!c.buy[i]) continue;
    h1Vol += c.q[i];
    if (W.isSniper(c.w[i])) h1Sniper += c.q[i];
  }
  const sniperEarlyShare = h1Vol > 0 ? h1Sniper / h1Vol : 0;

  // Share of supply bought by bundle wallets.
  let bundleBought = 0;
  for (const w of W.bundleWallets(c.pos, T)) bundleBought += st.bought.get(w) ?? 0;
  const bundleShare = bundleBought / c.supply;

  // Share of 24 hour volume from the top 3 wallets.
  const [lo24, hi24] = windowRange(c, T - 24 * HOUR, T);
  const byW = new Map<number, number>();
  let vol24 = 0;
  for (let i = lo24; i < hi24; i++) {
    vol24 += c.q[i];
    byW.set(c.w[i], (byW.get(c.w[i]) ?? 0) + c.q[i]);
  }
  const vols = [...byW.values()].sort((x, y) => y - x);
  const top3 = (vols[0] ?? 0) + (vols[1] ?? 0) + (vols[2] ?? 0);
  const washShare = vol24 > 0 ? top3 / vol24 : 0;

  const since = ctx.entry ? ctx.entry.t : c.launchedAt;
  const peak = peakSince(c, since, T);
  const drawdownFromPeak = peak > 0 && price > 0 ? Math.max(0, 1 - price / peak) : 0;
  const changeSinceEntry = ctx.entry && ctx.entry.price > 0 ? price / ctx.entry.price - 1 : 0;
  const volSinceLaunch = volume(c, -Infinity, T);
  const priceVsFirst = c.p.length && c.p[0] > 0 && price > 0 ? price / c.p[0] : 0;

  return {
    address: c.address,
    symbol: c.symbol,
    T,
    ageH: (T - c.launchedAt) / HOUR,
    price,
    buyers6h,
    buyers24h,
    holdersAtT,
    holderGrowth24h,
    creatorSoldFrac,
    creatorHeld: gHeld,
    creatorSoldSinceEntry,
    top10Share,
    finderBuyers,
    finderSellers6h,
    sniperEarlyShare,
    bundleShare,
    washShare,
    cloneOf: cloneOf(c, T, ctx.peers),
    mcapHype: Number.isNaN(price) ? 0 : price * c.supply,
    feeFrac: c.feeFrac,
    vol24hHype: vol24,
    drawdownFromPeak,
    changeSinceEntry,
    volSinceLaunch,
    priceVsFirst,
  };
}

// Core facts need no wallet state, so they are cheap for every old coin.
export interface CoreFacts {
  address: string;
  symbol: string;
  ageD: number;
  price: number;
  buyersByDay: [number, number, number]; // last day first
  mcapHype: number;
  feeFrac: number;
  vol24hHype: number;
}

export function coreFacts(c: Coin, T: number): CoreFacts {
  const D = 24 * HOUR;
  return {
    address: c.address,
    symbol: c.symbol,
    ageD: (T - c.launchedAt) / D,
    price: priceAt(c, T),
    buyersByDay: [distinctBuyers(c, T - D, T), distinctBuyers(c, T - 2 * D, T - D), distinctBuyers(c, T - 3 * D, T - 2 * D)],
    mcapHype: mcapAt(c, T),
    feeFrac: c.feeFrac,
    vol24hHype: volume(c, T - D, T),
  };
}
