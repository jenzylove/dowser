// Live reads from Montra's public API. Every figure shown from here is fetched, never typed.
const API = 'https://api.montramarkets.xyz/api';

export interface ApiToken {
  address: string;
  name: string;
  symbol: string;
  imageUrl?: string;
  quote?: { symbol: string; native?: boolean };
  marketCap?: string;
  volume24h?: string;
  volume24hUsd?: number;
  change24hPct?: number | null;
  holders: number;
  swaps?: number;
  launchedAt: number;
  lastTradeAt?: number;
  traders1h?: number;
}

export interface ApiStats { tokensLaunched: number; launched24h: number; holders: number; swaps24h?: number }

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`${API}${path}`, { signal });
  if (!r.ok) throw new Error('bad');
  return r.json() as Promise<T>;
}

export const stats = () => get<ApiStats>('/stats');
export const newest = (limit = 100) => get<{ tokens: ApiToken[] }>(`/tokens?sort=new&limit=${limit}`).then((x) => x.tokens);
export const search = (q: string, signal?: AbortSignal) =>
  get<{ tokens: ApiToken[] }>(`/tokens?search=${encodeURIComponent(q)}&limit=12`, signal).then((x) => x.tokens);
export const topVolume = (signal?: AbortSignal) =>
  get<{ tokens: ApiToken[] }>(`/tokens?sort=volume&limit=12`, signal).then((x) => x.tokens);
export const holders = (a: string, signal?: AbortSignal) =>
  get<{ holders: { address: string; pct: number; isCreator?: boolean }[] }>(`/tokens/${a}/holders?limit=10`, signal).then((x) => x.holders);

export interface ApiComposite {
  address: string;
  name: string;
  symbol: string;
  createdAt: number;
  holders: number;
  legs: { symbol: string; weightBps: number }[];
  heldUsd?: number;
}
export const composites = () =>
  get<{ composites: ApiComposite[]; totals: { composites: number; heldUsd: number; untrustedHeldUsd?: number; holders: number } }>('/composites');

// 18 decimal string to a number.
export const units = (s?: string) => (s ? Number(s) / 1e18 : undefined);
