// Which of Montra's own composites resting money sits in, and when it moves. Tested in docs/replay/PREREG-rotation.md.
//
// A composite's pool can trade above or below what its basket really holds. Montra publishes both. Resting money
// sits in the healthy composite whose pool is cheapest against its basket, and moves only when another is at least
// one point cheaper, so a move pays for its cost (two 0.3% pool fees and a little price impact).
import { RESERVES, type Reserve } from "./plan.ts";

export const ROTATE = {
  everyMs: 24 * 3600_000, // one look a day, as tested
  bandBps: 100, // move only for a gap of at least one point
  minDepthHype: 5, // pool depth Montra reports, in HYPE
  maxPremiumBps: 150, // never buy a pool more than 1.5% above its basket
} as const;

/** What Montra's API says about one composite. */
export interface ApiComposite {
  address: string;
  byMontra?: boolean;
  barred?: boolean;
  value?: { trusted?: boolean; stale?: unknown[] };
  pool?: { premiumBps: number | null; depthHype: string } | null;
}

export interface Candidate {
  asset: string;
  symbol: string;
  name: string;
  premiumBps: number | null;
  depthHype: number;
  healthy: boolean;
  why: string; // why it is or is not a candidate, in words
}

const lc = (a: string) => a.toLowerCase();
const pctOf = (bps: number) => `${(Math.abs(bps) / 100).toFixed(2)}% ${bps >= 0 ? "above" : "below"}`;

export function candidates(api: ApiComposite[], list: Reserve[] = RESERVES): Candidate[] {
  return list.map((r) => {
    const c = api.find((x) => lc(x.address) === lc(r.asset));
    const base = { asset: lc(r.asset), symbol: r.symbol, name: r.name };
    if (!c || !c.pool) return { ...base, premiumBps: null, depthHype: 0, healthy: false, why: "Montra lists no pool" };
    const depth = Number(c.pool.depthHype) / 1e18;
    const p = c.pool.premiumBps;
    const fail =
      c.byMontra === false ? "not made by Montra"
      : c.barred ? "barred on Montra"
      : c.value && c.value.trusted === false ? "Montra does not trust its basket value"
      : c.value?.stale && c.value.stale.length ? "part of its basket has no fresh price"
      : p === null || p === undefined ? "Montra gives no premium"
      : depth < ROTATE.minDepthHype ? `pool depth ${depth.toFixed(1)} HYPE, needs ${ROTATE.minDepthHype}`
      : p > ROTATE.maxPremiumBps ? `pool ${pctOf(p)} its basket, over the 1.5% limit`
      : "";
    return { ...base, premiumBps: p ?? null, depthHype: depth, healthy: !fail, why: fail || `pool ${pctOf(p!)} its basket` };
  });
}

export type Decision =
  | { move: false; why: string }
  | { move: true; from?: string; to: string; fromBps: number | null; toBps: number; why: string };

/** `held` is the reserve the vault holds now, if any. */
export function decide(held: string | undefined, cands: Candidate[]): Decision {
  const ok = cands.filter((c) => c.healthy).sort((a, b) => a.premiumBps! - b.premiumBps!);
  if (!ok.length) return { move: false, why: "no healthy composite to rest in: stay" };
  const best = ok[0];
  const cur = held ? cands.find((c) => c.asset === lc(held)) : undefined;
  if (!cur) return { move: true, to: best.asset, fromBps: null, toBps: best.premiumBps!, why: `Rest in ${best.name}: its ${best.why}, the cheapest of ${ok.length}.` };
  if (cur.asset === best.asset) return { move: false, why: `Stay in ${cur.name}: its ${cur.why}, still the cheapest.` };
  if (!cur.healthy)
    return { move: true, from: cur.asset, to: best.asset, fromBps: cur.premiumBps, toBps: best.premiumBps!, why: `Moved from ${cur.name} to ${best.name}: ${cur.name} is no longer healthy (${cur.why}); ${best.name}'s ${best.why}.` };
  const gap = cur.premiumBps! - best.premiumBps!;
  if (gap < ROTATE.bandBps)
    return { move: false, why: `Stay in ${cur.name}: ${best.name} is only ${(gap / 100).toFixed(2)} points cheaper, under the 1 point a move needs.` };
  return {
    move: true,
    from: cur.asset,
    to: best.asset,
    fromBps: cur.premiumBps,
    toBps: best.premiumBps!,
    why: `Moved from ${cur.name} to ${best.name}: ${cur.name}'s ${cur.why}, ${best.name}'s ${best.why}. ${(gap / 100).toFixed(2)} points cheaper.`,
  };
}
