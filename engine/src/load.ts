// Replay only: reads replay/cache/<address>.json.gz into compact coins, one file at a time.

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import type { FundEdge, Funding } from "./funding.ts";
import { HOUR, type Coin, WalletIds } from "./types.ts";

const gunzipAsync = promisify(gunzip);

interface RawTrade {
  block: number;
  logIndex: number;
  t: number;
  sender: string;
  trader: string;
  isBuy: boolean;
  quoteAmount: string;
  tokenAmount: string;
  price: string;
}

interface RawCoin {
  pulledAt: number;
  meta: {
    address: string;
    symbol: string;
    creator: string;
    launchedAt: number;
    supply: string;
    totalFeePips: number;
    quote?: { symbol?: string; native?: boolean };
  };
  trades: RawTrade[];
  candles: { t: number; close: string }[];
}

export function isHypeQuoted(meta: RawCoin["meta"]): boolean {
  return meta.quote?.native === true || meta.quote?.symbol === "HYPE";
}

export interface LoadOptions {
  end: number; // ignore anything after this time, ms
  only?: Set<string>; // load just these addresses
  maxFiles?: number; // stop after this many files (smoke tests)
}

export interface LoadStats {
  files: number;
  hypeCoins: number;
  skippedOtherQuote: number;
  trades: number;
  failed: string[];
}

// Yields coins lazily so callers can stop early or keep only what they need.
export async function* streamCoins(
  cacheDir: string,
  ids: WalletIds,
  opts: LoadOptions,
  stats: LoadStats,
): AsyncGenerator<Coin> {
  const names = (await readdir(cacheDir))
    .filter((f) => f.startsWith("0x") && f.endsWith(".json.gz"))
    .sort();
  let pos = 0;
  for (const name of names) {
    const addr = name.slice(0, -".json.gz".length);
    if (opts.only && !opts.only.has(addr)) continue;
    if (opts.maxFiles !== undefined && stats.files >= opts.maxFiles) break;
    stats.files++;
    let raw: RawCoin;
    try {
      const buf = await gunzipAsync(await readFile(join(cacheDir, name)));
      raw = JSON.parse(buf.toString("utf8")) as RawCoin;
    } catch {
      // A file still being written by the puller, skip it this run.
      stats.failed.push(addr);
      continue;
    }
    if (!isHypeQuoted(raw.meta)) {
      stats.skippedOtherQuote++;
      continue;
    }
    const coin = compact(raw, ids, pos, opts.end);
    if (coin.launchedAt > opts.end) continue;
    pos++;
    stats.hypeCoins++;
    stats.trades += coin.n;
    yield coin;
  }
}

export function compact(raw: RawCoin, ids: WalletIds, pos: number, end: number): Coin {
  const m = raw.meta;
  const creatorAddr = (m.creator || "").toLowerCase();
  const creator = creatorAddr ? ids.id(creatorAddr) : -1;
  const trades = raw.trades.filter((x) => x.t <= end);
  // Chain order, then time order kept stable.
  trades.sort((x, y) => x.block - y.block || x.logIndex - y.logIndex);
  const n = trades.length;
  const c: Coin = {
    pos,
    address: m.address.toLowerCase(),
    symbol: m.symbol ?? "",
    creator,
    launchedAt: m.launchedAt,
    supply: Number(m.supply) / 1e18,
    feeFrac: (m.totalFeePips ?? 10000) / 1e6,
    n,
    t: new Float64Array(n),
    block: new Float64Array(n),
    w: new Int32Array(n),
    buy: new Uint8Array(n),
    q: new Float64Array(n),
    a: new Float64Array(n),
    p: new Float64Array(n),
    candles: { t: new Float64Array(0), close: new Float64Array(0) },
  };
  let lastT = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = trades[i];
    // Block times never go back, clamp tiny clock noise so binary search stays valid.
    const t = Math.max(x.t, lastT);
    lastT = t;
    c.t[i] = t;
    c.block[i] = x.block;
    // The creator's own trades sometimes show the pool manager as trader.
    const sender = (x.sender || "").toLowerCase();
    c.w[i] = sender && sender === creatorAddr ? creator : ids.id(x.trader);
    c.buy[i] = x.isBuy ? 1 : 0;
    c.q[i] = Number(x.quoteAmount) / 1e18;
    c.a[i] = Number(x.tokenAmount) / 1e18;
    c.p[i] = Number(x.price);
  }
  const cs = (raw.candles || []).filter((k) => k.t + HOUR <= end).sort((x, y) => x.t - y.t);
  c.candles = {
    t: Float64Array.from(cs.map((k) => k.t)),
    close: Float64Array.from(cs.map((k) => Number(k.close))),
  };
  return c;
}

export async function loadCoins(
  cacheDir: string,
  ids: WalletIds,
  opts: LoadOptions,
): Promise<{ coins: Coin[]; stats: LoadStats }> {
  const stats: LoadStats = { files: 0, hypeCoins: 0, skippedOtherQuote: 0, trades: 0, failed: [] };
  const coins: Coin[] = [];
  for await (const c of streamCoins(cacheDir, ids, opts, stats)) coins.push(c);
  return { coins, stats };
}

interface RawFunding {
  lookbackH: number;
  launchMin: number;
  wallets: Record<string, { in: { from: string; t: number; valueWei: string; fromIsContract?: boolean; fromNonce?: number }[] }>;
  coins: Record<string, { transfers: { from: string; to: string; t: number; fromIsContract?: boolean; fromNonce?: number }[] }>;
}

export interface FundingStats {
  wallets: number;
  coins: number;
  edges: number;
  lookbackH: number;
}

// Reads replay/cache/_funding.json.gz (written by replay/funding.py) into incoming edges per wallet.
// Transfers after `end` are dropped. A sender never classified counts as a contract and one
// without a nonce counts as a service, so neither links anybody.
export async function loadFunding(
  cacheDir: string,
  ids: WalletIds,
  end: number,
): Promise<{ funding: Funding; stats: FundingStats } | undefined> {
  const path = join(cacheDir, "_funding.json.gz");
  if (!existsSync(path)) return undefined;
  const raw = JSON.parse((await gunzipAsync(await readFile(path))).toString("utf8")) as RawFunding;
  const funding: Funding = new Map();
  let edges = 0;
  const add = (to: string, e: FundEdge) => {
    if (e.t > end) return;
    const w = ids.id(to);
    let l = funding.get(w);
    if (!l) funding.set(w, (l = []));
    l.push(e);
    edges++;
  };
  for (const [w, rec] of Object.entries(raw.wallets)) {
    for (const r of rec.in) {
      add(w, {
        from: ids.id(r.from),
        t: r.t,
        contract: r.fromIsContract !== false,
        nonce: r.fromNonce,
        hype: Number(r.valueWei) / 1e18,
      });
    }
  }
  for (const [coin, rec] of Object.entries(raw.coins)) {
    for (const r of rec.transfers) {
      add(r.to, {
        from: ids.id(r.from),
        t: r.t,
        contract: r.fromIsContract !== false,
        nonce: r.fromNonce,
        hype: 0,
        token: coin.toLowerCase(),
      });
    }
  }
  for (const l of funding.values()) l.sort((x, y) => x.t - y.t);
  return {
    funding,
    stats: { wallets: Object.keys(raw.wallets).length, coins: Object.keys(raw.coins).length, edges, lookbackH: raw.lookbackH },
  };
}
