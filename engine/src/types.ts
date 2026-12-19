// Compact coin record. Trades are column arrays in chain order to keep memory low.

export const HOUR = 3_600_000;

export interface Candles {
  t: Float64Array; // hour start, ms
  close: Float64Array; // HYPE per token
}

export interface Coin {
  pos: number; // position in the coin list given to the wallet index
  address: string;
  symbol: string;
  creator: number; // wallet id, -1 if unknown
  launchedAt: number; // ms
  supply: number; // whole tokens
  feeFrac: number; // pool fee per side, 0.03 = 3%
  n: number; // trade count
  t: Float64Array; // ms
  block: Float64Array;
  w: Int32Array; // wallet id
  buy: Uint8Array; // 1 buy, 0 sell
  q: Float64Array; // HYPE
  a: Float64Array; // tokens
  p: Float64Array; // HYPE per token after the trade
  candles: Candles;
}

// Interns wallet addresses to small ints shared by every coin.
export class WalletIds {
  private map = new Map<string, number>();
  readonly list: string[] = [];
  id(addr: string): number {
    const k = addr.toLowerCase();
    let v = this.map.get(k);
    if (v === undefined) {
      v = this.list.length;
      this.map.set(k, v);
      this.list.push(k);
    }
    return v;
  }
  get(addr: string): number | undefined {
    return this.map.get(addr.toLowerCase());
  }
  get size(): number {
    return this.list.length;
  }
}

// First index with arr[i] > x.
export function upperBound(arr: Float64Array, x: number, lo = 0, hi = arr.length): number {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Last trade price at or before T, NaN if none.
export function priceAt(c: Coin, T: number): number {
  const i = upperBound(c.t, T) - 1;
  return i >= 0 ? c.p[i] : NaN;
}

// Last closed hourly close at or before T, falling back to the last trade price.
export function closeAt(c: Coin, T: number): number {
  const i = upperBound(c.candles.t, T - HOUR) - 1;
  const ci = i >= 0 ? c.candles.close[i] : NaN;
  const lastTrade = priceAt(c, T);
  // A trade after the last closed candle means the candle list lags, use the trade.
  if (Number.isNaN(ci)) return lastTrade;
  const tradeIdx = upperBound(c.t, T) - 1;
  if (tradeIdx >= 0 && c.t[tradeIdx] >= c.candles.t[i] + HOUR) return lastTrade;
  return ci;
}

// Fixture helper for tests and small tools.
export interface TradeIn {
  t: number;
  w: string;
  buy: boolean;
  q: number;
  a: number;
  p: number;
  block?: number;
}

export interface CoinIn {
  address: string;
  symbol?: string;
  creator?: string;
  launchedAt: number;
  supply?: number;
  feeFrac?: number;
  trades: TradeIn[];
  candles?: { t: number; close: number }[];
}

export function makeCoin(src: CoinIn, ids: WalletIds, pos: number): Coin {
  const n = src.trades.length;
  const c: Coin = {
    pos,
    address: src.address.toLowerCase(),
    symbol: src.symbol ?? src.address.slice(0, 6),
    creator: src.creator ? ids.id(src.creator) : -1,
    launchedAt: src.launchedAt,
    supply: src.supply ?? 1e9,
    feeFrac: src.feeFrac ?? 0.01,
    n,
    t: new Float64Array(n),
    block: new Float64Array(n),
    w: new Int32Array(n),
    buy: new Uint8Array(n),
    q: new Float64Array(n),
    a: new Float64Array(n),
    p: new Float64Array(n),
    candles: {
      t: Float64Array.from((src.candles ?? []).map((x) => x.t)),
      close: Float64Array.from((src.candles ?? []).map((x) => x.close)),
    },
  };
  src.trades.forEach((tr, i) => {
    c.t[i] = tr.t;
    c.block[i] = tr.block ?? Math.floor(tr.t / 1000);
    c.w[i] = ids.id(tr.w);
    c.buy[i] = tr.buy ? 1 : 0;
    c.q[i] = tr.q;
    c.a[i] = tr.a;
    c.p[i] = tr.p;
  });
  return c;
}
