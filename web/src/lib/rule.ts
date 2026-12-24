// Ported from keeper/src/rule.ts. Same semantics, so the demo judges a coin the way the keeper does.

export const RULE = {
  checkMs: 2 * 60_000,
  buyers: 50,
  maxPx: 1.5,
  tp: 5,
  sl: 0.5,
  trail: 0.3,
  holdMs: 6 * 3600_000,
} as const;

export type Rule = { checkMs: number; buyers: number; maxPx: number; tp: number; sl: number; trail: number; holdMs: number };

export interface Trade {
  t: number; // ms
  isBuy: boolean;
  trader: string;
  price: number; // HYPE per token
  id?: number; // Montra's trade id: chain order, breaks ties inside one second
  block?: number;
  sender?: string; // who sent the transaction; on a creator's first trade the trader is the pool manager
  hype?: number; // HYPE paid or received, when the coin is quoted in HYPE
}

export interface EntryCheck {
  pass: boolean;
  buyers: number;
  firstPrice: number;
  lastPrice: number;
  reason: string;
}

// Trades in the same second are ordered by Montra's id (chain order), so the first trade is the launch price itself.
export const byTime = (a: Trade, b: Trade) => a.t - b.t || (a.id ?? 0) - (b.id ?? 0);

/** Applies the entry rule to the trades seen up to launch + checkMs. Trades may come in any order. */
export function checkEntry(launchedAt: number, trades: Trade[], rule: Rule = RULE): EntryCheck {
  const T = launchedAt + rule.checkMs;
  const seen = trades.filter((x) => x.t <= T && x.price > 0).sort(byTime);
  const none = { pass: false, buyers: 0, firstPrice: 0, lastPrice: 0 };
  if (seen.length === 0) return { ...none, reason: 'no trades' };
  const buyers = new Set(seen.filter((x) => x.isBuy).map((x) => x.trader.toLowerCase())).size;
  const firstPrice = seen[0].price;
  const lastPrice = seen[seen.length - 1].price;
  const base = { buyers, firstPrice, lastPrice };
  if (buyers < rule.buyers) return { ...base, pass: false, reason: `${buyers} buyers` };
  if (lastPrice / firstPrice > rule.maxPx) {
    return { ...base, pass: false, reason: `already ${(lastPrice / firstPrice).toFixed(2)}x` };
  }
  return { ...base, pass: true, reason: 'pass' };
}

export interface Position {
  token: string;
  entryAt: number; // ms
  entryPrice: number;
  peak: number;
}

export type ExitReason = 'target' | 'floor' | 'trail' | 'time';

/** Updates the peak with the latest price and says whether to sell now. */
export function checkExit(p: Position, price: number, now: number, rule: Rule = RULE): ExitReason | null {
  if (price > p.peak) p.peak = price;
  const g = price / p.entryPrice;
  if (g >= rule.tp) return 'target';
  if (g <= rule.sl) return 'floor';
  if (price <= p.peak * (1 - rule.trail)) return 'trail';
  if (now - p.entryAt >= rule.holdMs) return 'time';
  return null;
}

export interface Replay {
  entry?: { t: number; price: number };
  exit?: { t: number; price: number; reason: ExitReason };
  peak?: { t: number; price: number };
  open: boolean; // still inside the six hours, no exit yet
  mult?: number; // exit (or last) price over entry price, before fees
  noTrade?: boolean; // passed, but nothing traded after two minutes
}

/**
 * Walks the trades after the check the way the keeper would: entry at the first trade at or after
 * launch + two minutes, then checkExit on every later trade. If six hours pass with no exit, it sells
 * at the last price inside the six hours, which is what a keeper reading spot would get.
 */
export function replayExit(launchedAt: number, trades: Trade[], now: number, rule: Rule = RULE): Replay {
  const T = launchedAt + rule.checkMs;
  const after = trades.filter((x) => x.t >= T && x.price > 0).sort(byTime);
  if (!after.length) return { open: false, noTrade: true };
  const e = after[0];
  const p: Position = { token: '', entryAt: e.t, entryPrice: e.price, peak: e.price };
  let peak = { t: e.t, price: e.price };
  let last = { t: e.t, price: e.price };
  for (const x of after.slice(1)) {
    if (x.t - p.entryAt >= rule.holdMs) break;
    const why = checkExit(p, x.price, x.t, rule);
    if (x.price >= peak.price) peak = { t: x.t, price: x.price };
    last = { t: x.t, price: x.price };
    if (why) return { entry: { t: e.t, price: e.price }, exit: { t: x.t, price: x.price, reason: why }, peak, open: false, mult: x.price / e.price };
  }
  const end = p.entryAt + rule.holdMs;
  if (now >= end) {
    const why = checkExit(p, last.price, end, rule) || 'time';
    return { entry: { t: e.t, price: e.price }, exit: { t: end, price: last.price, reason: why }, peak, open: false, mult: last.price / e.price };
  }
  return { entry: { t: e.t, price: e.price }, peak, open: true, mult: last.price / e.price };
}
