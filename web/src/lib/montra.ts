// Live reads from Montra's public API. Every figure shown from here is fetched, never typed.
import { byTime, type Trade } from './rule';

const API = 'https://api.montramarkets.xyz/api';

export interface ApiToken {
  address: string;
  name: string;
  symbol: string;
  imageUrl?: string;
  quote?: { symbol: string; native?: boolean };
  holders: number;
  swaps?: number;
  launchedAt: number;
  lastTradeAt?: number;
}

interface ApiTrade {
  id: number;
  t: number;
  isBuy: boolean;
  trader: string;
  price: string;
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`${API}${path}`, { signal });
  if (!r.ok) throw new Error('bad');
  return r.json() as Promise<T>;
}

export const search = (q: string, signal?: AbortSignal) =>
  get<{ tokens: ApiToken[] }>(`/tokens?search=${encodeURIComponent(q)}&limit=10`, signal).then((x) => x.tokens);
export const busiest = (signal?: AbortSignal) => get<{ tokens: ApiToken[] }>(`/tokens?sort=volume&limit=10`, signal).then((x) => x.tokens);

export const latest = (n = 50, signal?: AbortSignal) => get<{ tokens: ApiToken[] }>(`/tokens?sort=new&limit=${n}`, signal).then((x) => x.tokens);
export const token = (a: string, signal?: AbortSignal) => get<ApiToken | { token: ApiToken }>(`/tokens/${a}`, signal).then((x) => ('token' in x ? x.token : x));
export const stats = (signal?: AbortSignal) => get<{ tokensLaunched: number; launched24h: number }>(`/stats`, signal);

export interface ApiLeg {
  address: string;
  symbol: string;
  kind: string;
  weightBps: number;
  imageUrl?: string | null;
}
export interface ApiComposite {
  address: string;
  name: string;
  symbol: string;
  createdAt: number;
  holders: number;
  legs: ApiLeg[];
}
/** One composite as Montra itself lists it: its ticker, when it was made and what it holds. */
export const composite = (a: string, signal?: AbortSignal) => get<ApiComposite>(`/composites/${a.toLowerCase()}`, signal);

const PAGE = 200; // the API's largest page

async function page(token: string, before: number | null, signal?: AbortSignal): Promise<ApiTrade[]> {
  const d = await get<{ trades: ApiTrade[] }>(`/tokens/${token}/trades?limit=${PAGE}${before ? `&before=${before}` : ''}`, signal);
  return d.trades || [];
}

/**
 * Every trade of a coin from launch up to `until`, oldest first.
 * The API pages newest first by trade id, and ids rise with time across all coins. For an old coin
 * it first jumps to a page just past `until` by searching on ids, so it reads the window the rule
 * needs instead of every trade since. From there it pages back to the very first trade.
 */
export async function tradesUntil(token: string, until: number, onProgress?: (n: number) => void, signal?: AbortSignal): Promise<Trade[]> {
  const known: [number, number][] = []; // [id, t] of every trade seen
  const first = await page(token, null, signal);
  first.forEach((x) => known.push([x.id, x.t]));
  // A page is safe when its newest trade is after `until`: everything at or before `until` sits below it.
  let seed = first;
  const done = (p: ApiTrade[]) => p.length < PAGE || p[p.length - 1].t <= until;
  if (first.length && !done(first)) {
    let low = 0; // a before id known to be too early
    let high = first[0].id + 1; // a before id known to be safe
    for (let i = 0; i < 18 && !done(seed); i++) {
      const above = known.filter(([, t]) => t > until).reduce((m, x) => (x[0] < m[0] ? x : m), [Infinity, 0]);
      const below = known.filter(([, t]) => t <= until).reduce((m, x) => (x[0] > m[0] ? x : m), [-Infinity, 0]);
      let guess: number;
      if (Number.isFinite(below[0])) {
        const span = above[0] - below[0];
        guess = below[0] + (span * (until - below[1])) / Math.max(1, above[1] - below[1]) + span * 0.03 + 1;
      } else {
        // ids per ms across all of Montra, read off the pages so far
        const s = known.slice().sort((a, b) => a[0] - b[0]);
        const rate = (s[s.length - 1][0] - s[0][0]) / Math.max(1, s[s.length - 1][1] - s[0][1]);
        guess = s[0][0] - rate * (s[0][1] - until) * 0.97;
      }
      guess = Math.round(guess);
      if (!(guess > low && guess < high)) guess = Math.round((low + high) / 2);
      if (high - low < 2) break;
      const p = await page(token, guess, signal);
      p.forEach((x) => known.push([x.id, x.t]));
      if (p.length && p[0].t > until) {
        high = guess;
        seed = p;
      } else low = guess;
    }
  }
  const out: ApiTrade[] = [...seed];
  onProgress?.(out.length);
  let cur = seed;
  while (cur.length === PAGE) {
    cur = await page(token, cur[cur.length - 1].id, signal);
    out.push(...cur);
    onProgress?.(out.length);
    if (out.length > 80_000) break;
  }
  const seen = new Set<number>();
  return out
    .filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
    .filter((x) => x.t <= until)
    .map((x) => ({ t: x.t, isBuy: x.isBuy, trader: x.trader, price: Number(x.price), id: x.id }))
    .sort(byTime);
}
