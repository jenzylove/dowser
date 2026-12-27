// Montra's public API: new launches and a coin's trades. No key.
import type { Address, Hex } from "viem";
import { byTime, type Trade } from "./rule.ts";

const API = "https://api.montramarkets.xyz";

async function get<T>(path: string): Promise<T> {
  const r = await fetch(API + path, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`montra api ${r.status} ${path}`);
  return (await r.json()) as T;
}

export interface Launch {
  address: Address;
  symbol: string;
  name: string;
  launchedAt: number;
  poolId: Hex;
  native: boolean;
  swaps: number;
}

export async function newLaunches(): Promise<Launch[]> {
  const d = await get<{ tokens: any[] }>("/api/tokens?limit=50&sort=new");
  return d.tokens.map((t) => ({
    address: t.address,
    symbol: t.symbol,
    name: t.name,
    launchedAt: t.launchedAt,
    poolId: t.poolId,
    native: !!t.quote?.native,
    swaps: t.swaps ?? 0,
  }));
}

/** When a coin launched, by its address. */
export async function launchedAt(token: string): Promise<number | undefined> {
  const d = await get<{ tokens: any[] }>(`/api/tokens?search=${token}&limit=5`);
  return d.tokens?.find((t) => String(t.address).toLowerCase() === token.toLowerCase())?.launchedAt;
}

/** Every trade of a coin up to `until` (ms), oldest first. Pages back 100 at a time. */
export async function tradesUntil(token: Address, until: number, maxPages = 20): Promise<{ trades: Trade[]; newest: number }> {
  const out: Trade[] = [];
  let before: number | undefined;
  let newest = 0;
  for (let p = 0; p < maxPages; p++) {
    const d = await get<{ trades: any[] }>(`/api/tokens/${token}/trades?limit=100${before ? `&before=${before}` : ""}`);
    const page = d.trades ?? [];
    for (const x of page) {
      newest = Math.max(newest, x.t);
      if (x.t <= until) out.push({ t: x.t, isBuy: !!x.isBuy, trader: x.trader ?? x.sender, price: Number(x.price), id: Number(x.id), sender: x.sender, tx: x.txHash });
    }
    if (page.length < 100) break;
    before = page[page.length - 1].id;
  }
  out.sort(byTime);
  return { trades: out, newest };
}

/** Every composite Montra lists, with its pool, premium and basket value. */
export async function composites(): Promise<any[]> {
  const out: any[] = [];
  let next: string | null = null;
  for (let i = 0; i < 5; i++) {
    const d: any = await get<any>(`/api/composites?limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ""}`);
    out.push(...(d.composites || []));
    next = d.next || null;
    if (!next) break;
  }
  return out;
}
