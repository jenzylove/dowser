// Wallet classes as of time T.
// Every class fact is stored as an event stamped with the first moment it could be known.
// advanceTo(T) applies events up to T, so the replay moves forward without recomputing.

import { type BundleGroup, type Funding, coinFunding, hubTimes } from "./funding.ts";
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
  // Only a rise after hour one counts: a pump and dump inside the first hour is not a runner,
  // because nobody judging the coin at one hour could have caught it.
  for (let i = 0; i < c.n; i++) {
    if (c.t[i] <= h1T) continue;
    if (c.p[i] >= need) return { h1Price: h1, runnerAt: c.t[i] };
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

interface Ev {
  at: number;
  kind: 0 | 1 | 2; // 0 finder credit, 1 sniper early buy, 2 sniper flip
  w: number;
}

export class WalletIndex {
  T = -Infinity;
  readonly runner: RunnerInfo[];
  readonly linked: CreatorLink[];
  readonly bundles: BundleGroup[][];
  readonly creatorFunded: Map<number, number>[];
  private ev: Ev[] = [];
  private cursor = 0;
  private finderRunners: Int32Array;
  private sniperEarly: Int32Array;
  private sniperFlips: Int32Array;

  constructor(
    readonly coins: Coin[],
    readonly P: Params,
    nWallets: number,
    funding: Funding = new Map(),
  ) {
    this.finderRunners = new Int32Array(nWallets);
    this.sniperEarly = new Int32Array(nWallets);
    this.sniperFlips = new Int32Array(nWallets);
    const hubs = hubTimes(coins, P, funding);
    this.runner = [];
    this.linked = [];
    this.bundles = [];
    this.creatorFunded = [];
    for (const c of coins) {
      const info = runnerInfo(c, P);
      const link = creatorLinked(c);
      this.runner[c.pos] = info;
      this.linked[c.pos] = link;
      const cf = coinFunding(c, P, funding, hubs, link.wallets, link.knownAt);
      this.bundles[c.pos] = cf.groups;
      this.creatorFunded[c.pos] = cf.creatorFunded;
      // Creator funded wallets are known at their buy, before any finder credit (buy + 24h).
      const notFinders = new Set([...link.wallets, ...cf.creatorFunded.keys()]);
      for (const f of finderCredits(c, P, info, notFinders)) this.ev.push({ at: f.at, kind: 0, w: f.w });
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

  // Bundle groups of a coin as of T: members known by T, funder not yet a hub.
  bundleGroups(pos: number, T = this.T): { funder: number; members: number[] }[] {
    const out: { funder: number; members: number[] }[] = [];
    for (const g of this.bundles[pos]) {
      if (T >= g.until) continue;
      const members = g.members.filter((_, k) => g.at[k] <= T);
      if (members.length > 0) out.push({ funder: g.funder, members });
    }
    return out;
  }

  // Bundle wallets of a coin whose membership was known by T.
  bundleWallets(pos: number, T = this.T): number[] {
    const s = new Set<number>();
    for (const g of this.bundleGroups(pos, T)) for (const w of g.members) s.add(w);
    return [...s];
  }

  // The creator, buyers in its first block once that block is known, and early buyers
  // it or they funded once those buys are known.
  creatorGroup(pos: number, T = this.T): Set<number> {
    const l = this.linked[pos];
    const out = l.knownAt <= T ? new Set(l.wallets) : new Set(this.coins[pos].creator >= 0 ? [this.coins[pos].creator] : []);
    for (const [w, at] of this.creatorFunded[pos]) if (at <= T) out.add(w);
    return out;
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
