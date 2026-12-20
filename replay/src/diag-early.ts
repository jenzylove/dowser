// Diagnostic, train half only: what does each launch look like at 30, 60 and 90 minutes,
// and which early signals separate the coins that later ran (10x over their hour one price) from the rest.
// Features use only trades up to the check time; the runner label is the outcome.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CoinState, WalletIds, coinFeatures, normSymbol, withParams, HOUR } from "../../engine/src/index.ts";
import { distinctBuyers, volume } from "../../engine/src/features.ts";
import { loadCoins, loadFunding } from "../../engine/src/load.ts";
import { makeWorld } from "./sim.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = process.env.CACHE_DIR ? join(ROOT, process.env.CACHE_DIR) : join(ROOT, "cache");
// Default: the train half of the universe cache. With CACHE_DIR (an on-chain scan), every coin up to now.
let mid: number;
if (process.env.CACHE_DIR) mid = Date.now();
else {
  const uni = JSON.parse(readFileSync(join(CACHE, "_universe.json"), "utf8"));
  const start = Math.min(...uni.coins.map((c: { launchedAt: number }) => c.launchedAt));
  mid = start + Math.floor((uni.pulledAt - start) / 2);
}
const ids = new WalletIds();
const { coins } = await loadCoins(CACHE, ids, { end: mid });
const fund = await loadFunding(CACHE, ids, mid);
const P = withParams();
const world = makeWorld(coins, P, ids.size, fund?.funding);
const W = world.W;
const AGES = [0.5, 1, 1.5];
// only coins whose outcome had at least 3 days to show inside the train half
const pool = coins.filter((c) => c.launchedAt + 3 * 24 * HOUR <= mid);
const checks: { T: number; c: (typeof coins)[0]; age: number }[] = [];
for (const c of pool) for (const a of AGES) checks.push({ T: c.launchedAt + a * HOUR, c, age: a });
checks.sort((x, y) => x.T - y.T);
const states = new Map<number, CoinState>();
const rows: Record<string, number | string | boolean>[] = [];
for (const k of checks) {
  W.advanceTo(k.T);
  let st = states.get(k.c.pos);
  if (!st) { st = new CoinState(k.c); states.set(k.c.pos, st); }
  st.advance(k.T);
  const f = coinFeatures(st, k.T, { wallets: W, P, peers: world.bySymbol.get(normSymbol(k.c.symbol)) });
  const first = k.c.p[0];
  rows.push({
    sym: k.c.symbol, age: k.age, runner: W.runner[k.c.pos].runnerAt < Infinity,
    buyers: distinctBuyers(k.c, k.c.launchedAt, k.T), finders: f.finderBuyers, holders: f.holdersAtT,
    bundle: f.bundleShare, sniper: f.sniperEarlyShare, creatorSold: f.creatorSoldFrac, top10: f.top10Share,
    mcap: f.mcapHype, priceVsFirst: first > 0 ? f.price / first : 0, volHype: volume(k.c, k.c.launchedAt, k.T),
    fee: k.c.feeFrac, clone: f.cloneOf ? 1 : 0,
  });
}
writeFileSync(join(ROOT, "results", process.env.CACHE_DIR ? "diag-early-all.json" : "diag-early.json"), JSON.stringify(rows));
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
for (const a of AGES) {
  const at = rows.filter((r) => r.age === a);
  const R = at.filter((r) => r.runner), N = at.filter((r) => !r.runner);
  console.log(`\nage ${a * 60} min: ${at.length} launches, ${R.length} later ran (${((R.length / at.length) * 100).toFixed(1)}%)`);
  console.log("feature        runners p25/p50/p75        others p25/p50/p75");
  for (const key of ["buyers", "finders", "holders", "bundle", "sniper", "creatorSold", "top10", "mcap", "priceVsFirst", "volHype"]) {
    const r = R.map((x) => x[key] as number), n = N.map((x) => x[key] as number);
    const f = (xs: number[]) => [0.25, 0.5, 0.75].map((p) => q(xs, p).toPrecision(3)).join(" / ");
    console.log(`${key.padEnd(14)} ${f(r).padEnd(26)} ${f(n)}`);
  }
}
