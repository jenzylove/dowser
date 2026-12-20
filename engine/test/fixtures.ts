// Small hand built coins for tests. Times are seconds after launch.

import type { Funding } from "../src/funding.ts";
import { type Coin, type TradeIn, WalletIds, makeCoin } from "../src/types.ts";

export const L = Date.UTC(2026, 10, 10, 0, 0, 0); // a fixed launch time
export const H = 3_600_000;
export const S = 1000;

// [seconds after launch, wallet, "b" or "s", tokens, price after trade, block?]
export type Row = [number, string, "b" | "s", number, number, number?];

export interface Spec {
  address: string;
  symbol?: string;
  creator?: string;
  launchedAt?: number;
  supply?: number;
  feeFrac?: number;
  rows: Row[];
  candles?: boolean; // build hourly candles from the rows
}

export function rowsToTrades(launch: number, rows: Row[]): TradeIn[] {
  return rows.map(([s, w, side, a, p, blk]) => ({
    t: launch + s * S,
    w,
    buy: side === "b",
    a,
    p,
    q: a * p,
    block: blk ?? Math.floor(launch / 1000) + s,
  }));
}

export function hourlyCandles(launch: number, rows: Row[]): { t: number; close: number }[] {
  const by = new Map<number, number>();
  for (const [s, , , , p] of rows) {
    const t = launch + s * S;
    by.set(Math.floor(t / H) * H, p);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([t, close]) => ({ t, close }));
}

export function build(specs: Spec[], ids = new WalletIds()): { coins: Coin[]; ids: WalletIds } {
  const coins = specs.map((sp, pos) => {
    const launch = sp.launchedAt ?? L;
    return makeCoin(
      {
        address: sp.address,
        symbol: sp.symbol,
        creator: sp.creator,
        launchedAt: launch,
        supply: sp.supply,
        feeFrac: sp.feeFrac,
        trades: rowsToTrades(launch, sp.rows),
        candles: sp.candles ? hourlyCandles(launch, sp.rows) : [],
      },
      ids,
      pos,
    );
  });
  return { coins, ids };
}

// Same coins with every trade and candle after T removed.
export function truncate(specs: Spec[], T: number): Spec[] {
  return specs.map((sp) => {
    const launch = sp.launchedAt ?? L;
    return { ...sp, rows: sp.rows.filter((r) => launch + r[0] * S <= T) };
  });
}

// A runner: early buyers at price 1, climbs to `top` by hour `h`.
export function runnerRows(early: string[], top = 20, h = 5): Row[] {
  const rows: Row[] = [[0, "dev", "b", 1000, 1]];
  early.forEach((w, i) => rows.push([60 + i, w, "b", 100, 1]));
  rows.push([3600, "x1", "b", 10, 1]);
  rows.push([h * 3600, "x2", "b", 10, top]);
  return rows;
}

// [receiver, sender, seconds after launch, HYPE, sender is a contract?, coin address if a coin transfer, sender nonce]
export type FundRow = [string, string, number, number, boolean?, string?, number?];

export function fundingOf(rows: FundRow[], ids: WalletIds, launch = L): Funding {
  const f: Funding = new Map();
  for (const [to, from, s, hype, contract, token, nonce] of rows) {
    const w = ids.id(to);
    const l = f.get(w) ?? [];
    l.push({ from: ids.id(from), t: launch + s * S, contract: contract ?? false, nonce: nonce ?? 5, hype: token ? 0 : hype, token });
    f.set(w, l);
  }
  for (const l of f.values()) l.sort((x, y) => x.t - y.t);
  return f;
}
