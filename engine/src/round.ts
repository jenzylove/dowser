// One engine round: drops, graduations, adds, target weights, turnover, and a reason per coin.

import type { CoreFacts, Entry, Features } from "./features.ts";
import type { Params } from "./params.ts";
import { coreFail, rankCore, rankRising, risingGateFails } from "./select.ts";
import { WHYPE, buildTargets, risingAssigned, risingTarget, turnover } from "./weights.ts";

export type Layer = "core" | "rising";

export interface Member {
  address: string;
  symbol: string;
  layer: Layer;
  entry: Entry;
  goodRounds: number;
}

export interface EngineState {
  members: Map<string, Member>;
  rounds: number; // recipes emitted so far
}

export function emptyState(): EngineState {
  return { members: new Map(), rounds: 0 };
}

export interface RoundInput {
  T: number;
  state: EngineState;
  held: Map<string, number>; // current weights after price drift, WHYPE included
  memberFeatures: Map<string, Features>; // every Rising member
  core: CoreFacts[]; // Core facts for old coins, every Core member, and Rising members
  rising: Features[]; // Rising candidates that are not members
  P: Params;
}

export type Action = "add" | "keep" | "grow" | "graduate" | "trim";

export interface RecipeLine {
  address: string;
  symbol: string;
  layer: Layer;
  weight: number;
  action: Action;
  reason: string;
}

export interface OutLine {
  address: string;
  symbol: string;
  layer: Layer;
  reason: string;
}

export interface RoundOutput {
  T: number;
  emitted: boolean;
  turnover: number;
  state: EngineState;
  targets: Map<string, number>;
  recipe: RecipeLine[];
  outs: OutLine[];
  adds: string[];
  drops: string[];
  waiting: string[]; // adds held back because turnover was too small
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => Math.round(x).toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

// First drop rule a Rising member breaks, as a plain sentence, or null.
export function risingDropReason(f: Features, P: Params): string | null {
  if (f.finderSellers6h >= P.DROP_FINDER_SELLERS)
    return `Out: ${plural(f.finderSellers6h, "finder", "finders")} sold in the last 6 hours.`;
  if (f.buyers6h < P.DROP_MIN_BUYERS6H) return `Out: only ${plural(f.buyers6h, "buyer", "buyers")} in the last 6 hours.`;
  if (f.drawdownFromPeak >= P.DROP_DRAWDOWN) return `Out: down ${pct(f.drawdownFromPeak)} from its peak since entry.`;
  if (f.creatorSoldSinceEntry > P.DROP_CREATOR_SOLD)
    return `Out: the creator group sold ${pct(f.creatorSoldSinceEntry)} of its holding since entry.`;
  const fails = risingGateFails(f, P, true);
  if (fails.length > 0) return `Out: ${fails[0].why}.`;
  return null;
}

function risingInReason(f: Features, rounds: number, isNew: boolean): string {
  const parts: string[] = [];
  if (f.finderBuyers > 0) parts.push(`${plural(f.finderBuyers, "finder", "finders")} ${isNew ? "hold" : "still hold"}`);
  parts.push(`${plural(f.buyers6h, "buyer", "buyers")} in 6 hours`);
  if (f.holderGrowth24h > 0) parts.push(`${plural(f.holderGrowth24h, "new holder", "new holders")} in a day`);
  const lead = isNew ? "In" : `In, round ${rounds + 1}`;
  return `${lead}: ${parts.join(", ")}.`;
}

function coreInReason(cf: CoreFacts, graduated: boolean): string {
  const lead = graduated ? "In: graduated to Core" : "In: Core";
  return `${lead}, ${plural(cf.buyersByDay[0], "buyer", "buyers")} in the last day, ${num(cf.mcapHype)} HYPE market cap.`;
}

export function runRound(inp: RoundInput): RoundOutput {
  const { T, P, held } = inp;
  const members = new Map<string, Member>();
  for (const [k, m] of inp.state.members) members.set(k, { ...m });

  const outs: OutLine[] = [];
  const drops: string[] = [];
  const adds: string[] = [];
  const graduated = new Set<string>();
  const reasons = new Map<string, string>();

  const coreBy = new Map(inp.core.map((c) => [c.address, c]));
  const ranked = rankCore(inp.core, P);
  const rankOf = new Map(ranked.map((c, i) => [c.address, i + 1]));

  const drop = (m: Member, reason: string) => {
    members.delete(m.address);
    drops.push(m.address);
    outs.push({ address: m.address, symbol: m.symbol, layer: m.layer, reason });
  };

  // 1. Core members leave when they fail the Core rules or fall too far down the ranking.
  for (const m of [...members.values()]) {
    if (m.layer !== "core") continue;
    const cf = coreBy.get(m.address);
    if (!cf) {
      drop(m, "Out: no trades to judge it by.");
      continue;
    }
    const fail = coreFail(cf, P);
    if (fail) {
      drop(m, `Out: ${fail}.`);
      continue;
    }
    const r = rankOf.get(m.address) ?? Infinity;
    if (r > P.CORE_KEEP_RANK) {
      drop(m, `Out: fell to rank ${r} by daily volume.`);
      continue;
    }
    reasons.set(m.address, coreInReason(cf, false));
  }
  let coreCount = [...members.values()].filter((m) => m.layer === "core").length;

  // 2. Rising members: drop, graduate, or grow.
  for (const m of [...members.values()]) {
    if (m.layer !== "rising") continue;
    const f = inp.memberFeatures.get(m.address);
    if (!f) {
      drop(m, "Out: no trades to judge it by.");
      continue;
    }
    const why = risingDropReason(f, P);
    if (why) {
      drop(m, why);
      continue;
    }
    const cf = coreBy.get(m.address);
    const r = rankOf.get(m.address);
    if (cf && r !== undefined && r <= P.CORE_SLOTS && coreCount < P.CORE_SLOTS) {
      m.layer = "core";
      coreCount++;
      graduated.add(m.address);
      reasons.set(m.address, coreInReason(cf, true));
      continue;
    }
    reasons.set(m.address, risingInReason(f, m.goodRounds, false));
    if (f.buyers6h >= P.G_BUYERS6H && f.finderSellers6h === 0) m.goodRounds++;
  }

  // 3. Fill Core slots from the top of the ranking.
  for (const cf of ranked) {
    if (coreCount >= P.CORE_SLOTS || members.size >= P.MAX_COINS) break;
    if (members.has(cf.address)) continue;
    members.set(cf.address, {
      address: cf.address,
      symbol: cf.symbol,
      layer: "core",
      entry: { t: T, price: cf.price, creatorHeld: 0 },
      goodRounds: 0,
    });
    coreCount++;
    adds.push(cf.address);
    reasons.set(cf.address, coreInReason(cf, false));
  }

  // 4. Fill Rising slots from the best scores.
  let risingCount = [...members.values()].filter((m) => m.layer === "rising").length;
  for (const pick of rankRising(inp.rising, P)) {
    if (risingCount >= P.RISING_SLOTS || members.size >= P.MAX_COINS) break;
    const f = pick.f;
    if (members.has(f.address)) continue;
    members.set(f.address, {
      address: f.address,
      symbol: f.symbol,
      layer: "rising",
      entry: { t: T, price: f.price, creatorHeld: f.creatorHeld },
      goodRounds: 0,
    });
    risingCount++;
    adds.push(f.address);
    reasons.set(f.address, risingInReason(f, 0, true));
  }

  // 5. Targets.
  const risingW = new Map<string, number>();
  const coreM = new Map<string, number>();
  for (const m of members.values()) {
    if (m.layer === "rising") {
      risingW.set(m.address, risingTarget(held.get(m.address) ?? 0, risingAssigned(m.goodRounds, P), P));
    } else {
      coreM.set(m.address, coreBy.get(m.address)?.mcapHype ?? 0);
    }
  }
  const targets = buildTargets(risingW, coreM, P);
  const to = turnover(held, targets);
  const emitted = to >= P.MIN_TURNOVER || drops.length > 0;

  if (!emitted) {
    // Nothing trades. Evidence counts and graduation labels still carry forward.
    const kept = new Map<string, Member>();
    for (const [k, m] of members) if (inp.state.members.has(k)) kept.set(k, m);
    const waiting = adds.slice();
    return {
      T,
      emitted: false,
      turnover: to,
      state: { members: kept, rounds: inp.state.rounds },
      targets: new Map(held),
      recipe: [],
      outs: [],
      adds: [],
      drops: [],
      waiting,
    };
  }

  const recipe: RecipeLine[] = [];
  const addSet = new Set(adds);
  for (const m of members.values()) {
    const w = targets.get(m.address) ?? 0;
    const h = held.get(m.address) ?? 0;
    let action: Action = addSet.has(m.address) ? "add" : graduated.has(m.address) ? "graduate" : "keep";
    let reason = reasons.get(m.address) ?? "In.";
    if (action === "keep" && h > P.ANY_CAP + 1e-9 && w <= P.ANY_CAP + 1e-9) {
      action = "trim";
      reason = `Trim: grew to ${pct(h)}, cut back to the ${pct(P.ANY_CAP)} cap.`;
    } else if (action === "keep" && m.layer === "rising" && w > h + 1e-9) {
      action = "grow";
    }
    recipe.push({ address: m.address, symbol: m.symbol, layer: m.layer, weight: w, action, reason });
  }
  recipe.sort((a, b) => b.weight - a.weight);
  return {
    T,
    emitted: true,
    turnover: to,
    state: { members, rounds: inp.state.rounds + 1 },
    targets,
    recipe,
    outs,
    adds,
    drops,
    waiting: [],
  };
}

export { WHYPE };
