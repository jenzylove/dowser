// The tested rule, as frozen in replay/fast/best.json and passed on sealed week three.
// Entry: 2 minutes after launch, at least 50 distinct buyers, last price at most 1.5x the first trade.
// Exit: 5x take profit, 0.5x floor, 30% off the peak since entry, or 6 hours, whichever comes first.

export const RULE = {
  checkMs: 2 * 60_000,
  buyers: 50,
  maxPx: 1.5,
  tp: 5,
  sl: 0.5,
  trail: 0.3,
  holdMs: 6 * 3600_000,
} as const;

export interface Trade {
  t: number; // ms
  isBuy: boolean;
  trader: string;
  price: number; // HYPE per token
  id?: number; // Montra's trade id: chain order, breaks ties inside one second
  sender?: string; // the address that called the pool: a router for most trades
  tx?: string; // the transaction hash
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
export function checkEntry(launchedAt: number, trades: Trade[], rule = RULE): EntryCheck {
  const T = launchedAt + rule.checkMs;
  const seen = trades.filter((x) => x.t <= T && x.price > 0).sort(byTime);
  const none = { pass: false, buyers: 0, firstPrice: 0, lastPrice: 0 };
  if (seen.length === 0) return { ...none, reason: "no trades" };
  const buyers = new Set(seen.filter((x) => x.isBuy).map((x) => x.trader.toLowerCase())).size;
  const firstPrice = seen[0].price;
  const lastPrice = seen[seen.length - 1].price;
  const base = { buyers, firstPrice, lastPrice };
  if (buyers < rule.buyers) return { ...base, pass: false, reason: `${buyers} buyers` };
  if (lastPrice / firstPrice > rule.maxPx) {
    return { ...base, pass: false, reason: `already ${(lastPrice / firstPrice).toFixed(2)}x` };
  }
  return { ...base, pass: true, reason: "pass" };
}

export interface Position {
  token: string;
  entryAt: number; // ms
  entryPrice: number; // HYPE per token paid, fees in
  peak: number;
}

export type ExitReason = "target" | "floor" | "trail" | "time";

/** Updates the peak with the latest price and says whether to sell now. */
export function checkExit(p: Position, price: number, now: number, rule = RULE): ExitReason | null {
  if (price > p.peak) p.peak = price;
  const g = price / p.entryPrice;
  if (g >= rule.tp) return "target";
  if (g <= rule.sl) return "floor";
  if (price <= p.peak * (1 - rule.trail)) return "trail";
  if (now - p.entryAt >= rule.holdMs) return "time";
  return null;
}
