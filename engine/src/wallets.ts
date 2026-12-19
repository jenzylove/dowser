// Wallet classes as of time T.
// Every class fact is stored as an event stamped with the first moment it could be known.
// advanceTo(T) applies events up to T, so the replay moves forward without recomputing.

import type { Params } from "./params.ts";
import { HOUR, type Coin } from "./types.ts";

export interface RunnerInfo {
  h1Price: number; // last trade price at or before launch + 1 hour
  runnerAt: number; // first moment the coin counts as a runner, Infinity if never
}

// Hour one price and the moment the coin became a runner.
export function runnerInfo(c: Coin, P: Params): RunnerInfo {
  const h1T = c.launchedAt + HOUR;
  let h1 = NaN;
  for (let i = 0; i < c.n && c.t[i] <= h1T; i++) h1 = c.p[i];
  if (!(h1 > 0)) return { h1Price: NaN, runnerAt: Infinity };
  const need = Math.max(P.RUNNER_MULT * h1, P.RUNNER_MIN_MCAP_HYPE / c.supply);
  for (let i = 0; i < c.n; i++) {
    if (c.p[i] >= need) return { h1Price: h1, runnerAt: Math.max(c.t[i], h1T) };
  }
  return { h1Price: h1, runnerAt: Infinity };
}

export function isRunnerAt(c: Coin, T: number, P: Params): boolean {
  return runnerInfo(c, P).runnerAt <= T;
}

export interface CreatorLink {
  wallets: Set<number>;
  knownAt: number;
}

// The creator plus every wallet that bought in the creator's first trade block.
export function creatorLinked(c: Coin): CreatorLink {
  const wallets = new Set<number>();
  if (c.creator < 0) return { wallets, knownAt: c.launchedAt };
  wallets.add(c.creator);
  let first = -1;
  for (let i = 0; i < c.n; i++) {
    if (c.w[i] === c.creator) {
      first = i;
      break;
    }
  }
  if (first < 0) return { wallets, knownAt: c.launchedAt };
  const blk = c.block[first];
  let knownAt = c.t[first];
  // Trades are in chain order, so the block's trades are contiguous around first.
  let lo = first;
  while (lo > 0 && c.block[lo - 1] === blk) lo--;
  for (let i = lo; i < c.n && c.block[i] === blk; i++) {
    if (c.buy[i]) wallets.add(c.w[i]);
    knownAt = Math.max(knownAt, c.t[i]);
  }
  return { wallets, knownAt };
}

// Finder credits a runner gives: wallet, and when the credit becomes known.
export function finderCredits(c: Coin, P: Params, info: RunnerInfo, linked: Set<number>): { w: number; at: number }[] {
  if (!Number.isFinite(info.runnerAt)) return [];
  const earlyEnd = c.launchedAt + P.FINDER_EARLY_H * HOUR;
  const mult = P.FINDER_EARLY_MULT * info.h1Price;
  // Index of the first trade at or above the early multiple.
  let iMult = c.n;
  for (let i = 0; i < c.n; i++) {
    if (c.p[i] >= mult) {
      iMult = i;
      break;
    }
  }
  const firstBuy = new Map<number, number>();
  const bought = new Map<number, number>();
  for (let i = 0; i < iMult && c.t[i] <= earlyEnd; i++) {
    if (!c.buy[i]) continue;
    const w = c.w[i];
    if (linked.has(w)) continue;
    if (!firstBuy.has(w)) firstBuy.set(w, c.t[i]);
    bought.set(w, (bought.get(w) ?? 0) + c.a[i]);
  }
  if (firstBuy.size === 0) return [];
  // Sells within 24 hours of each wallet's first early buy.
  const sold = new Map<number, number>();
  for (let i = 0; i < c.n; i++) {
    if (c.buy[i]) continue;
    const b = firstBuy.get(c.w[i]);
    if (b === undefined) continue;
    if (c.t[i] >= b && c.t[i] <= b + 24 * HOUR) sold.set(c.w[i], (sold.get(c.w[i]) ?? 0) + c.a[i]);
  }
  const out: { w: number; at: number }[] = [];
  for (const [w, b] of firstBuy) {
    const A = bought.get(w) ?? 0;
    const S = sold.get(w) ?? 0;
    if (S <= P.FINDER_MAX_SOLD_24H * A) out.push({ w, at: Math.max(info.runnerAt, b + 24 * HOUR) });
  }
  return out;
}

// Early buys in a coin and whether each flipped, known once the flip window closes.
export function sniperOutcomes(c: Coin, P: Params): { w: number; flipped: boolean; at: number }[] {
  const winEnd = c.launchedAt + P.SNIPER_WINDOW_S * 1000;
  const firstBuy = new Map<number, number>();
  const bought = new Map<number, number>();
  for (let i = 0; i < c.n && c.t[i] <= winEnd; i++) {
    if (!c.buy[i]) continue;
    const w = c.w[i];
    if (!firstBuy.has(w)) firstBuy.set(w, c.t[i]);
    bought.set(w, (bought.get(w) ?? 0) + c.a[i]);
  }
  if (firstBuy.size === 0) return [];
  const flipMs = P.SNIPER_FLIP_MIN * 60_000;
  const sold = new Map<number, number>();
  for (let i = 0; i < c.n; i++) {
    if (c.buy[i]) continue;
    const b = firstBuy.get(c.w[i]);
    if (b === undefined) continue;
    if (c.t[i] >= b && c.t[i] <= b + flipMs) sold.set(c.w[i], (sold.get(c.w[i]) ?? 0) + c.a[i]);
  }
  const out: { w: number; flipped: boolean; at: number }[] = [];
  for (const [w, b] of firstBuy) {
    const A = bought.get(w) ?? 0;
    const S = sold.get(w) ?? 0;
    out.push({ w, flipped: A > 0 && S > P.SNIPER_FLIP_FRAC * A, at: b + flipMs });
  }
  return out;
}

export interface FirstTrade {
  coin: number; // coin pos
  t: number;
  block: number;
  idx: number;
  buy: boolean;
}

// Each wallet's first trade across every coin given.
export function firstTrades(coins: Coin[], nWallets: number): (FirstTrade | undefined)[] {
  const out: (FirstTrade | undefined)[] = new Array(nWallets);
  for (const c of coins) {
    for (let i = 0; i < c.n; i++) {
      const w = c.w[i];
      const cur = out[w];
      if (!cur || c.t[i] < cur.t || (c.t[i] === cur.t && c.block[i] < cur.block)) {
        out[w] = { coin: c.pos, t: c.t[i], block: c.block[i], idx: i, buy: c.buy[i] === 1 };
      }
    }
  }
  return out;
}

// Bundle wallets of one coin: fresh wallets whose first ever trade was a buy here,
// inside the first minutes, within BUNDLE_WINDOW_S of another such wallet.
export function bundleMembers(
  c: Coin,
  P: Params,
  first: (FirstTrade | undefined)[],
  exclude: Set<number>,
): Map<number, number> {
  const end = c.launchedAt + P.BUNDLE_LAUNCH_MIN * 60_000;
  const fresh: { w: number; t: number }[] = [];
  for (let i = 0; i < c.n && c.t[i] <= end; i++) {
    const f = first[c.w[i]];
    if (f && f.coin === c.pos && f.idx === i && f.buy && !exclude.has(c.w[i])) fresh.push({ w: c.w[i], t: c.t[i] });
  }
  const win = P.BUNDLE_WINDOW_S * 1000;
  const members = new Map<number, number>(); // wallet to the moment membership is known
  for (let k = 0; k < fresh.length; k++) {
    const prevClose = k > 0 && fresh[k].t - fresh[k - 1].t <= win;
    const nextClose = k + 1 < fresh.length && fresh[k + 1].t - fresh[k].t <= win;
    if (prevClose) members.set(fresh[k].w, fresh[k].t);
    else if (nextClose) members.set(fresh[k].w, fresh[k + 1].t);
  }
  return members;
}

interface Ev {
  at: number;
  kind: 0 | 1 | 2; // 0 finder credit, 1 sniper early buy, 2 sniper flip
  w: number;
}

export class WalletIndex {
  T = -Infinity;
  readonly runner: RunnerInfo[];
  readonly linked: CreatorLink[];
  readonly bundles: Map<number, number>[];
  private ev: Ev[] = [];
  private cursor = 0;
  private finderRunners: Int32Array;
  private sniperEarly: Int32Array;
  private sniperFlips: Int32Array;

  constructor(
    readonly coins: Coin[],
    readonly P: Params,
    nWallets: number,
  ) {
    this.finderRunners = new Int32Array(nWallets);
    this.sniperEarly = new Int32Array(nWallets);
    this.sniperFlips = new Int32Array(nWallets);
    const first = firstTrades(coins, nWallets);
    this.runner = [];
    this.linked = [];
    this.bundles = [];
    for (const c of coins) {
      const info = runnerInfo(c, P);
      const link = creatorLinked(c);
      this.runner[c.pos] = info;
      this.linked[c.pos] = link;
      this.bundles[c.pos] = bundleMembers(c, P, first, new Set(c.creator >= 0 ? [c.creator] : []));
      for (const f of finderCredits(c, P, info, link.wallets)) this.ev.push({ at: f.at, kind: 0, w: f.w });
      for (const s of sniperOutcomes(c, P)) {
        this.ev.push({ at: s.at, kind: 1, w: s.w });
        if (s.flipped) this.ev.push({ at: s.at, kind: 2, w: s.w });
      }
    }
    this.ev.sort((x, y) => x.at - y.at);
  }

  advanceTo(T: number): void {
    if (T < this.T) throw new Error("WalletIndex only moves forward");
    while (this.cursor < this.ev.length && this.ev[this.cursor].at <= T) {
      const e = this.ev[this.cursor++];
      if (e.kind === 0) this.finderRunners[e.w]++;
      else if (e.kind === 1) this.sniperEarly[e.w]++;
      else this.sniperFlips[e.w]++;
    }
    this.T = T;
  }

  finderRunnerCount(w: number): number {
    return this.finderRunners[w] ?? 0;
  }

  isFinder(w: number): boolean {
    return (this.finderRunners[w] ?? 0) >= this.P.FINDER_MIN_RUNNERS;
  }

  isSniper(w: number): boolean {
    const f = this.sniperFlips[w] ?? 0;
    const e = this.sniperEarly[w] ?? 0;
    return f >= this.P.SNIPER_MIN_COINS && e > 0 && f / e >= this.P.SNIPER_RATE;
  }

  isRunner(pos: number, T = this.T): boolean {
    return this.runner[pos].runnerAt <= T;
  }

  // Bundle wallets of a coin whose membership was known by T.
  bundleWallets(pos: number, T = this.T): number[] {
    const out: number[] = [];
    for (const [w, at] of this.bundles[pos]) if (at <= T) out.push(w);
    return out;
  }

  creatorGroup(pos: number, T = this.T): Set<number> {
    const l = this.linked[pos];
    return l.knownAt <= T ? l.wallets : new Set(this.coins[pos].creator >= 0 ? [this.coins[pos].creator] : []);
  }

  finderCount(): number {
    let k = 0;
    for (let w = 0; w < this.finderRunners.length; w++) if (this.isFinder(w)) k++;
    return k;
  }

  sniperCount(): number {
    let k = 0;
    for (let w = 0; w < this.sniperFlips.length; w++) if (this.isSniper(w)) k++;
    return k;
  }
}
