// Target weights. Anything not given to a coin goes to WHYPE.

import type { Params } from "./params.ts";

export const WHYPE = "WHYPE";

// Weight a Rising coin has earned after this many good rounds.
export function risingAssigned(goodRounds: number, P: Params): number {
  return Math.min(P.RISING_CAP, P.PROBATION_W + goodRounds * P.GROW_STEP);
}

// A Rising coin keeps what it gained from price, up to ANY_CAP, and never sits below what it earned.
export function risingTarget(held: number, assigned: number, P: Params): number {
  return Math.min(P.ANY_CAP, Math.max(held, assigned));
}

// Split a budget in proportion to raw scores, no coin above cap. Leftover is returned.
export function cappedSplit(raw: Map<string, number>, budget: number, cap: number): { w: Map<string, number>; left: number } {
  const w = new Map<string, number>();
  let open = [...raw.keys()].filter((k) => (raw.get(k) ?? 0) > 0);
  let left = budget;
  // Water filling: fix capped coins, share the rest again.
  while (open.length > 0 && left > 1e-12) {
    const sum = open.reduce((s, k) => s + (raw.get(k) ?? 0), 0);
    const capped: string[] = [];
    for (const k of open) {
      const share = (left * (raw.get(k) ?? 0)) / sum;
      if ((w.get(k) ?? 0) + share > cap) capped.push(k);
    }
    if (capped.length === 0) {
      for (const k of open) w.set(k, (w.get(k) ?? 0) + (left * (raw.get(k) ?? 0)) / sum);
      left = 0;
      break;
    }
    for (const k of capped) {
      left -= cap - (w.get(k) ?? 0);
      w.set(k, cap);
    }
    open = open.filter((k) => !capped.includes(k));
  }
  return { w, left: Math.max(0, left) };
}

// Core weights proportional to the square root of market cap.
export function coreWeights(mcaps: Map<string, number>, budget: number, P: Params): { w: Map<string, number>; left: number } {
  const raw = new Map<string, number>();
  for (const [k, m] of mcaps) raw.set(k, Math.sqrt(Math.max(0, m)));
  return cappedSplit(raw, budget, P.ANY_CAP);
}

// Full target: Rising first, Core fills up to CORE_TOTAL_WEIGHT of what is left, rest to WHYPE.
export function buildTargets(
  rising: Map<string, number>,
  coreMcaps: Map<string, number>,
  P: Params,
): Map<string, number> {
  const out = new Map<string, number>();
  let risingSum = 0;
  for (const [k, w] of rising) {
    out.set(k, w);
    risingSum += w;
  }
  // Rising can never take more than everything.
  if (risingSum > 1) {
    for (const [k, w] of out) out.set(k, w / risingSum);
    risingSum = 1;
  }
  const coreBudget = Math.min(P.CORE_TOTAL_WEIGHT, Math.max(0, 1 - risingSum));
  const core = coreWeights(coreMcaps, coreBudget, P);
  for (const [k, w] of core.w) out.set(k, w);
  let sum = 0;
  for (const w of out.values()) sum += w;
  out.set(WHYPE, Math.max(0, 1 - sum));
  return out;
}

// Half the sum of absolute weight changes, WHYPE included.
export function turnover(from: Map<string, number>, to: Map<string, number>): number {
  const keys = new Set([...from.keys(), ...to.keys()]);
  let s = 0;
  for (const k of keys) s += Math.abs((to.get(k) ?? 0) - (from.get(k) ?? 0));
  return s / 2;
}
