// Replays the engine over history, plus the two baselines, all valued in HYPE.

import {
  type Coin,
  CoinState,
  type CoreFacts,
  type EngineState,
  type Features,
  type Funding,
  HOUR,
  type OutLine,
  type Params,
  type RecipeLine,
  WHYPE,
  WalletIndex,
  closeAt,
  coinFeatures,
  coreFacts,
  distinctBuyers,
  emptyState,
  mcapAt,
  normSymbol,
  priceAt,
  rankRising,
  risingGateFails,
  runRound,
  turnover,
} from "../../engine/src/index.ts";

export interface Period {
  start: number;
  end: number;
}

// Hourly closes for every coin over the period, built on first use.
export class PriceGrid {
  readonly hours: number[] = [];
  private cache = new Map<number, Float64Array>();
  constructor(
    readonly coins: Coin[],
    readonly first: number,
    readonly last: number,
  ) {
    for (let h = first; h <= last; h += HOUR) this.hours.push(h);
  }
  idx(T: number): number {
    return Math.round((T - this.first) / HOUR);
  }
  series(pos: number): Float64Array {
    let s = this.cache.get(pos);
    if (!s) {
      const c = this.coins[pos];
      s = new Float64Array(this.hours.length);
      for (let k = 0; k < this.hours.length; k++) s[k] = closeAt(c, this.hours[k]);
      this.cache.set(pos, s);
    }
    return s;
  }
  close(pos: number, T: number): number {
    return this.series(pos)[this.idx(T)];
  }
}

export interface Metrics {
  finalMultiple: number;
  maxDrawdown: number;
  rounds: number;
  adds: number;
  drops: number;
  costPaid: number; // HYPE paid in fees and slippage, per 1 HYPE started
  runnersInPeriod: number;
  runnersCaught: number;
  runnersMissed: number;
  addedThatDied: number;
}

export interface RoundLog {
  T: number;
  iso: string;
  turnover: number;
  value: number;
  cost: number;
  recipe: RecipeLine[];
  outs: OutLine[];
  whype: number;
}

export interface MissLog {
  address: string;
  symbol: string;
  launchedAt: number;
  runnerAt: number;
  reasons: [string, number][]; // gate and how many rounds it blocked
}

export interface DeathLog {
  address: string;
  symbol: string;
  addedAt: number;
  entryPrice: number;
  endPrice: number;
  why: string;
}

export interface DowserResult {
  metrics: Metrics;
  evaluations: number;
  path: [number, number][];
  rounds: RoundLog[];
  adds: { T: number; address: string; symbol: string; layer: string; reason: string }[];
  drops: { T: number; address: string; symbol: string; layer: string; reason: string }[];
  caught: { address: string; symbol: string; firstHeld: number; runnerAt: number }[];
  missed: MissLog[];
  died: DeathLog[];
}

export interface BaselineResult {
  metrics: Metrics;
  path: [number, number][];
}

export interface World {
  coins: Coin[];
  P: Params;
  W: WalletIndex;
  bySymbol: Map<string, Coin[]>;
  byAddress: Map<string, Coin>;
}

export function makeWorld(coins: Coin[], P: Params, nWallets: number, funding?: Funding): World {
  const bySymbol = new Map<string, Coin[]>();
  for (const c of coins) {
    const k = normSymbol(c.symbol);
    const l = bySymbol.get(k) ?? [];
    l.push(c);
    bySymbol.set(k, l);
  }
  return {
    coins,
    P,
    W: new WalletIndex(coins, P, nWallets, funding),
    bySymbol,
    byAddress: new Map(coins.map((c) => [c.address, c])),
  };
}

export function steps(period: Period, P: Params): { first: number; list: number[] } {
  const cad = P.CADENCE_H * HOUR;
  const first = Math.ceil(period.start / cad) * cad;
  const list: number[] = [];
  for (let T = first; T <= period.end; T += cad) list.push(T);
  return { first, list };
}

function maxDrawdown(path: [number, number][]): number {
  let peak = -Infinity;
  let dd = 0;
  for (const [, v] of path) {
    if (v > peak) peak = v;
    if (peak > 0) dd = Math.max(dd, 1 - v / peak);
  }
  return dd;
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ");

// Runners launched in the period and runner by its end.
export function periodRunners(world: World, period: Period): Coin[] {
  return world.coins.filter(
    (c) => c.launchedAt >= period.start && c.launchedAt <= period.end && world.W.runner[c.pos].runnerAt <= period.end,
  );
}

// Montra charges an anti-snipe fee of up to 99% at launch, gone within at most 30 minutes.
// The decay curve is not published, so a buy in that window pays a straight line from 99% down to the
// pool fee. Every strategy pays it the same way.
export const SNIPE_FEE = 0.99;
export const SNIPE_WINDOW_MS = 30 * 60 * 1000;
export function buyFee(c: Coin, T: number, isBuy: boolean): number {
  if (!isBuy) return c.feeFrac;
  const age = T - c.launchedAt;
  if (age >= SNIPE_WINDOW_MS || age < 0) return c.feeFrac;
  return Math.max(c.feeFrac, SNIPE_FEE * (1 - age / SNIPE_WINDOW_MS));
}

class Book {
  hype = 1;
  units = new Map<number, number>(); // coin pos to tokens
  cost = 0;

  value(grid: PriceGrid, T: number): number {
    let v = this.hype;
    for (const [pos, u] of this.units) {
      const p = grid.close(pos, T);
      if (p > 0) v += u * p;
    }
    return v;
  }

  weights(grid: PriceGrid, T: number, world: World): Map<string, number> {
    const V = this.value(grid, T);
    const w = new Map<string, number>();
    for (const [pos, u] of this.units) {
      const p = grid.close(pos, T);
      w.set(world.coins[pos].address, p > 0 ? (u * p) / V : 0);
    }
    w.set(WHYPE, this.hype / V);
    return w;
  }

  // Trade to target weights. Each traded delta pays its coin's pool fee plus slippage.
  rebalance(grid: PriceGrid, T: number, world: World, targets: Map<string, number>, slipBps: number): number {
    const V = this.value(grid, T);
    const held = this.weights(grid, T, world);
    let cost = 0;
    const keys = new Set([...held.keys(), ...targets.keys()]);
    for (const k of keys) {
      if (k === WHYPE) continue;
      const c = world.byAddress.get(k)!;
      const delta = (targets.get(k) ?? 0) - (held.get(k) ?? 0);
      const d = Math.abs(delta) * V;
      cost += d * (buyFee(c, T, delta > 0) + slipBps / 10_000);
    }
    const V2 = V - cost;
    const units = new Map<number, number>();
    let used = 0;
    for (const [k, w] of targets) {
      if (k === WHYPE || w <= 0) continue;
      const c = world.byAddress.get(k)!;
      const p = grid.close(c.pos, T);
      if (!(p > 0)) continue; // no price, the weight stays in WHYPE
      units.set(c.pos, (w * V2) / p);
      used += w * V2;
    }
    this.units = units;
    this.hype = V2 - used;
    this.cost += cost;
    return cost;
  }
}

export function runDowser(world: World, period: Period): DowserResult {
  const { P, W, coins } = world;
  const { list } = steps(period, P);
  const grid = new PriceGrid(coins, list[0], list[list.length - 1]);
  const roundSet = new Set(list);
  const book = new Book();
  let state: EngineState = emptyState();
  const states = new Map<number, CoinState>();
  const stateOf = (c: Coin, T: number) => {
    let s = states.get(c.pos);
    if (!s) {
      s = new CoinState(c);
      states.set(c.pos, s);
    }
    s.advance(T);
    return s;
  };
  const byLaunch = [...coins].sort((a, b) => a.launchedAt - b.launchedAt);

  const path: [number, number][] = [];
  const rounds: RoundLog[] = [];
  const adds: DowserResult["adds"] = [];
  const drops: DowserResult["drops"] = [];
  const firstHeld = new Map<string, { T: number; price: number }>();
  const blockers = new Map<number, Map<string, number>>();
  const block = (pos: number, why: string) => {
    const m = blockers.get(pos) ?? new Map<string, number>();
    m.set(why, (m.get(why) ?? 0) + 1);
    blockers.set(pos, m);
  };
  let evaluations = 0;

  for (const T of grid.hours) {
    if (roundSet.has(T)) {
      evaluations++;
      W.advanceTo(T);
      const members = state.members;
      const minCoreLaunch = T - P.CORE_MIN_AGE_D * 24 * HOUR;

      // Core facts: old coins with enough market cap, plus every member.
      const core: CoreFacts[] = [];
      for (const c of byLaunch) {
        if (c.launchedAt > T) break;
        const isMember = members.has(c.address);
        if (!isMember && (c.launchedAt > minCoreLaunch || mcapAt(c, T) < P.CORE_MIN_MCAP_HYPE)) continue;
        core.push(coreFacts(c, T));
      }

      // Rising members with entry aware features.
      const memberFeatures = new Map<string, Features>();
      for (const m of members.values()) {
        if (m.layer !== "rising") continue;
        const c = world.byAddress.get(m.address)!;
        const st = stateOf(c, T);
        memberFeatures.set(
          m.address,
          coinFeatures(st, T, { wallets: W, P, peers: world.bySymbol.get(normSymbol(c.symbol)), entry: m.entry }),
        );
      }

      // Rising candidates in the age window. Cheap gates first, full features after.
      const rising: Features[] = [];
      const lo = T - P.RISING_MAX_AGE_H * HOUR;
      const hi = T - P.RISING_MIN_AGE_H * HOUR;
      for (const c of byLaunch) {
        if (c.launchedAt > hi) break;
        if (c.launchedAt < lo || members.has(c.address)) continue;
        const b6 = distinctBuyers(c, T - 6 * HOUR, T);
        if (b6 < P.G_BUYERS6H) {
          block(c.pos, "buyers6h");
          continue;
        }
        if (mcapAt(c, T) < P.G_MIN_MCAP_HYPE) {
          block(c.pos, "mcap");
          continue;
        }
        const st = stateOf(c, T);
        const f = coinFeatures(st, T, { wallets: W, P, peers: world.bySymbol.get(normSymbol(c.symbol)) });
        const fails = risingGateFails(f, P);
        if (fails.length > 0) for (const g of fails) block(c.pos, g.gate);
        rising.push(f);
      }

      const held = book.weights(grid, T, world);
      const out = runRound({ T, state, held, memberFeatures, core, rising, P });
      state = out.state;

      // Passed every gate but did not get in this round.
      const inNow = new Set(out.state.members.keys());
      for (const pick of rankRising(rising, P)) {
        if (inNow.has(pick.f.address)) continue;
        const c = world.byAddress.get(pick.f.address)!;
        block(c.pos, out.waiting.includes(c.address) ? "waiting for turnover" : "outranked or slots full");
      }

      if (out.emitted) {
        const V = book.value(grid, T);
        const cost = book.rebalance(grid, T, world, out.targets, P.SLIPPAGE_BPS);
        rounds.push({
          T,
          iso: iso(T),
          turnover: out.turnover,
          value: V,
          cost,
          recipe: out.recipe,
          outs: out.outs,
          whype: out.targets.get(WHYPE) ?? 0,
        });
        for (const a of out.adds) {
          const l = out.recipe.find((r) => r.address === a)!;
          adds.push({ T, address: a, symbol: l.symbol, layer: l.layer, reason: l.reason });
          if (!firstHeld.has(a)) firstHeld.set(a, { T, price: grid.close(world.byAddress.get(a)!.pos, T) });
        }
        for (const o of out.outs) drops.push({ T, address: o.address, symbol: o.symbol, layer: o.layer, reason: o.reason });
      }

      // Forget state of coins that can no longer enter and are not held.
      for (const [pos, _] of states) {
        const c = coins[pos];
        if (!state.members.has(c.address) && c.launchedAt < lo) states.delete(pos);
      }
    }
    path.push([T, book.value(grid, T)]);
  }

  const end = grid.hours[grid.hours.length - 1];
  const runners = periodRunners(world, { start: period.start, end });
  const caught: DowserResult["caught"] = [];
  const missed: MissLog[] = [];
  for (const c of runners) {
    const fh = firstHeld.get(c.address);
    if (fh) caught.push({ address: c.address, symbol: c.symbol, firstHeld: fh.T, runnerAt: W.runner[c.pos].runnerAt });
    else
      missed.push({
        address: c.address,
        symbol: c.symbol,
        launchedAt: c.launchedAt,
        runnerAt: W.runner[c.pos].runnerAt,
        reasons: [...(blockers.get(c.pos) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]),
      });
  }
  const died = deaths(world, grid, firstHeld, end, P);

  const final = path[path.length - 1][1];
  return {
    metrics: {
      finalMultiple: final,
      maxDrawdown: maxDrawdown(path),
      rounds: rounds.length,
      adds: adds.length,
      drops: drops.length,
      costPaid: book.cost,
      runnersInPeriod: runners.length,
      runnersCaught: caught.length,
      runnersMissed: missed.length,
      addedThatDied: died.length,
    },
    evaluations,
    path,
    rounds,
    adds,
    drops,
    caught,
    missed,
    died,
  };
}

// A coin died if by the end it lost 90% from where it was first bought, or nobody bought it in the last 72 hours.
function deaths(
  world: World,
  grid: PriceGrid,
  firstHeld: Map<string, { T: number; price: number }>,
  end: number,
  P: Params,
): DeathLog[] {
  void P;
  const out: DeathLog[] = [];
  for (const [a, fh] of firstHeld) {
    const c = world.byAddress.get(a)!;
    const endPrice = priceAt(c, end);
    const buyers72 = distinctBuyers(c, end - 72 * HOUR, end);
    let why = "";
    if (endPrice <= 0.1 * fh.price) why = `down ${Math.round((1 - endPrice / fh.price) * 100)}% from first entry`;
    else if (buyers72 === 0 && end - fh.T >= 72 * HOUR) why = "no buyers in the last 72 hours";
    if (why) out.push({ address: a, symbol: c.symbol, addedAt: fh.T, entryPrice: fh.price, endPrice, why });
  }
  return out;
}

// Baseline 1: hold the top N coins by market cap at each round, equal weight, same turnover rule and costs.
export function runTopMcap(world: World, period: Period, N: number): BaselineResult {
  const { P, coins } = world;
  const { list } = steps(period, P);
  const grid = new PriceGrid(coins, list[0], list[list.length - 1]);
  const roundSet = new Set(list);
  const book = new Book();
  const path: [number, number][] = [];
  let rounds = 0;
  let adds = 0;
  let drops = 0;
  const everHeld = new Set<string>();
  const firstHeld = new Map<string, { T: number; price: number }>();
  for (const T of grid.hours) {
    if (roundSet.has(T)) {
      const ranked = coins
        .filter((c) => c.launchedAt <= T)
        .map((c) => ({ c, m: mcapAt(c, T) }))
        .filter((x) => x.m > 0 && grid.close(x.c.pos, T) > 0)
        .sort((a, b) => b.m - a.m)
        .slice(0, N);
      const targets = new Map<string, number>(ranked.map((x) => [x.c.address, 1 / ranked.length]));
      targets.set(WHYPE, ranked.length ? 0 : 1);
      const held = book.weights(grid, T, world);
      if (turnover(held, targets) >= P.MIN_TURNOVER) {
        for (const k of targets.keys()) if (k !== WHYPE && !held.has(k)) adds++;
        for (const k of held.keys()) if (k !== WHYPE && !targets.has(k)) drops++;
        book.rebalance(grid, T, world, targets, P.SLIPPAGE_BPS);
        rounds++;
        for (const x of ranked) {
          everHeld.add(x.c.address);
          if (!firstHeld.has(x.c.address)) firstHeld.set(x.c.address, { T, price: grid.close(x.c.pos, T) });
        }
      }
    }
    path.push([T, book.value(grid, T)]);
  }
  const end = grid.hours[grid.hours.length - 1];
  const runners = periodRunners(world, { start: period.start, end });
  const caught = runners.filter((c) => everHeld.has(c.address)).length;
  return {
    metrics: {
      finalMultiple: path[path.length - 1][1],
      maxDrawdown: maxDrawdown(path),
      rounds,
      adds,
      drops,
      costPaid: book.cost,
      runnersInPeriod: runners.length,
      runnersCaught: caught,
      runnersMissed: runners.length - caught,
      addedThatDied: deaths(world, grid, firstHeld, end, P).length,
    },
    path,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Baseline 2: each window puts an equal slice of HYPE into one coin launched in that window,
// picked at random, held to the end. Averaged over many fixed seeds.
export function runRandomLaunches(world: World, period: Period, seeds: number, baseSeed: number): BaselineResult & { perSeedFinal: number[] } {
  const { P, coins } = world;
  const { list } = steps(period, P);
  const grid = new PriceGrid(coins, list[0], list[list.length - 1]);
  const cad = P.CADENCE_H * HOUR;
  const slip = P.SLIPPAGE_BPS / 10_000;
  const slice = 1 / list.length;
  const byWindow = list.map((T) =>
    coins.filter((c) => c.launchedAt > T - cad && c.launchedAt <= T && grid.close(c.pos, T) > 0),
  );
  const sum = new Float64Array(grid.hours.length);
  const perSeedFinal: number[] = [];
  const perSeedDD: number[] = [];
  let caughtSum = 0;
  let diedSum = 0;
  let addsSum = 0;
  const end = grid.hours[grid.hours.length - 1];
  const runners = new Set(periodRunners(world, { start: period.start, end }).map((c) => c.address));
  let costSum = 0;
  for (let s = 0; s < seeds; s++) {
    const rnd = mulberry32(baseSeed + s);
    // One slot per window: the coin bought there, or -1 if the window had no launch.
    const pos = new Int32Array(list.length).fill(-1);
    const units = new Float64Array(list.length);
    const at = list.map((T) => grid.idx(T));
    const picked = new Map<string, { T: number; price: number }>();
    list.forEach((T, k) => {
      const cands = byWindow[k];
      if (cands.length === 0) return;
      const c = cands[Math.floor(rnd() * cands.length)];
      const p = grid.close(c.pos, T);
      const cost = slice * (buyFee(c, T, true) + slip);
      costSum += cost;
      pos[k] = c.pos;
      units[k] = (slice - cost) / p;
      addsSum++;
      if (!picked.has(c.address)) picked.set(c.address, { T, price: p });
    });
    const path: [number, number][] = [];
    for (let h = 0; h < grid.hours.length; h++) {
      let v = 0;
      for (let k = 0; k < list.length; k++) {
        // Before its window, or a window with no launch, the slice is still HYPE.
        if (at[k] > h || pos[k] < 0) v += slice;
        else {
          const p = grid.series(pos[k])[h];
          if (p > 0) v += units[k] * p;
        }
      }
      sum[h] += v;
      path.push([grid.hours[h], v]);
    }
    perSeedFinal.push(path[path.length - 1][1]);
    perSeedDD.push(maxDrawdown(path));
    for (const a of picked.keys()) if (runners.has(a)) caughtSum++;
    diedSum += deaths(world, grid, picked, end, P).length;
  }
  const path: [number, number][] = grid.hours.map((t, h) => [t, sum[h] / seeds]);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    metrics: {
      finalMultiple: mean(perSeedFinal),
      maxDrawdown: mean(perSeedDD),
      rounds: list.length,
      adds: addsSum / seeds,
      drops: 0,
      costPaid: costSum / seeds,
      runnersInPeriod: runners.size,
      runnersCaught: caughtSum / seeds,
      runnersMissed: runners.size - caughtSum / seeds,
      addedThatDied: diedSum / seeds,
    },
    path,
    perSeedFinal,
  };
}
