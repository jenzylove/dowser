// Core and Rising selection, gates and score.

import type { CoreFacts, Features } from "./features.ts";
import type { Params } from "./params.ts";

export type GateName =
  | "age"
  | "buyers6h"
  | "creatorSold"
  | "top10"
  | "bundle"
  | "sniper"
  | "wash"
  | "clone"
  | "fee"
  | "finders"
  | "volume"
  | "pumped"
  | "mcap";

export interface GateFail {
  gate: GateName;
  why: string; // plain sentence fragment, no hyphens or dashes
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => Math.round(x).toLocaleString("en-US");

// Every Rising gate this coin fails. forMember skips the entry only gates
// (age window and the entry buyer count, which has its own lower drop line).
export function risingGateFails(f: Features, P: Params, forMember = false): GateFail[] {
  const out: GateFail[] = [];
  if (!forMember) {
    if (f.ageH < P.RISING_MIN_AGE_H) out.push({ gate: "age", why: `only ${f.ageH.toFixed(1)} hours old` });
    if (f.ageH > P.RISING_MAX_AGE_H) out.push({ gate: "age", why: `older than ${P.RISING_MAX_AGE_H} hours` });
    if (f.buyers6h < P.G_BUYERS6H)
      out.push({ gate: "buyers6h", why: `${num(f.buyers6h)} buyers in 6 hours, needs ${P.G_BUYERS6H}` });
  }
  if (!forMember && f.finderBuyers < P.G_MIN_FINDERS)
    out.push({ gate: "finders", why: `${num(f.finderBuyers)} proven early buyers hold it, needs ${P.G_MIN_FINDERS}` });
  if (!forMember && f.volSinceLaunch < P.G_MIN_VOL_LAUNCH)
    out.push({ gate: "volume", why: `${num(f.volSinceLaunch)} HYPE traded since launch, needs ${P.G_MIN_VOL_LAUNCH}` });
  if (!forMember && f.priceVsFirst > P.G_MAX_PRICE_VS_FIRST)
    out.push({ gate: "pumped", why: `already ${f.priceVsFirst.toFixed(1)}x its first price` });
  if (f.creatorSoldFrac > P.G_CREATOR_SOLD)
    out.push({ gate: "creatorSold", why: `the creator group sold ${pct(f.creatorSoldFrac)} of what it bought` });
  if (f.top10Share > P.G_TOP10)
    out.push({ gate: "top10", why: `the top 10 wallets hold ${pct(f.top10Share)} of what wallets hold` });
  if (f.bundleShare > P.G_BUNDLE) out.push({ gate: "bundle", why: `bundle wallets bought ${pct(f.bundleShare)} of supply` });
  if (f.sniperEarlyShare > P.G_SNIPER)
    out.push({ gate: "sniper", why: `snipers made ${pct(f.sniperEarlyShare)} of first hour buying` });
  if (f.washShare > P.G_WASH)
    out.push({ gate: "wash", why: `3 wallets made ${pct(f.washShare)} of the last day's volume` });
  if (f.cloneOf) out.push({ gate: "clone", why: `it copies the name of ${f.cloneOf}, an older and bigger coin` });
  if (f.feeFrac > P.G_MAX_FEE)
    out.push({ gate: "fee", why: `its pool fee is ${pct(f.feeFrac)}, the vault takes ${pct(P.G_MAX_FEE)} at most` });
  const minMcap = forMember ? P.DROP_MIN_MCAP_HYPE : P.G_MIN_MCAP_HYPE;
  if (f.mcapHype < minMcap) out.push({ gate: "mcap", why: `market cap is ${num(f.mcapHype)} HYPE, needs ${minMcap}` });
  return out;
}

export function risingScore(f: Features, P: Params): number {
  return (
    P.W_FINDER * f.finderBuyers +
    P.W_GROWTH * f.holderGrowth24h -
    P.W_SNIPER * f.sniperEarlyShare -
    P.W_BUNDLE * f.bundleShare
  );
}

// Why a Core candidate fails the Core rules, or null if it passes.
export function coreFail(cf: CoreFacts, P: Params): string | null {
  if (cf.ageD < P.CORE_MIN_AGE_D) return `only ${cf.ageD.toFixed(1)} days old`;
  if (cf.feeFrac > P.G_MAX_FEE) return `its pool fee is ${(cf.feeFrac * 100).toFixed(0)}%, too high to move through the vault`;
  if (cf.mcapHype < P.CORE_MIN_MCAP_HYPE) return `market cap fell to ${num(cf.mcapHype)} HYPE`;
  const low = Math.min(...cf.buyersByDay);
  if (low < P.CORE_MIN_BUYERS_DAY) return `only ${num(low)} buyers on one of the last 3 days`;
  return null;
}

// Core eligible coins ranked by 24 hour volume.
export function rankCore(cands: CoreFacts[], P: Params): CoreFacts[] {
  return cands.filter((c) => coreFail(c, P) === null).sort((a, b) => b.vol24hHype - a.vol24hHype);
}

export interface RisingPick {
  f: Features;
  score: number;
}

// Rising candidates that pass every gate, best score first.
export function rankRising(cands: Features[], P: Params): RisingPick[] {
  return cands
    .filter((f) => risingGateFails(f, P).length === 0)
    .map((f) => ({ f, score: risingScore(f, P) }))
    .sort((a, b) => b.score - a.score || b.f.buyers6h - a.f.buyers6h);
}
