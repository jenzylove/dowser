// Walks one coin hour by hour and shows its features and every gate it fails.
// Usage: npm run probe -- <address> [--hours 72]

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CoinState,
  DEFAULTS,
  HOUR,
  WalletIds,
  coinFeatures,
  normSymbol,
  risingGateFails,
  risingScore,
} from "../../engine/src/index.ts";
import { loadCoins, loadFunding } from "../../engine/src/load.ts";
import { makeWorld } from "./sim.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, "..", "cache");

async function main() {
  const addr = (process.argv[2] ?? "").toLowerCase();
  if (!addr.startsWith("0x")) throw new Error("give a coin address");
  const hi = process.argv.indexOf("--hours");
  const P = DEFAULTS;
  const maxH = hi >= 0 ? Number(process.argv[hi + 1]) : P.RISING_MAX_AGE_H;
  const uni = JSON.parse(readFileSync(join(CACHE, "_universe.json"), "utf8")) as { pulledAt: number };
  const end = uni.pulledAt;

  const ids = new WalletIds();
  const { coins, stats } = await loadCoins(CACHE, ids, { end });
  const fund = await loadFunding(CACHE, ids, end);
  const world = makeWorld(coins, P, ids.size, fund?.funding);
  const c = world.byAddress.get(addr);
  if (!c) throw new Error(`${addr} is not in the cache yet (${stats.hypeCoins} HYPE coins loaded)`);
  const info = world.W.runner[c.pos];
  console.log(`${c.symbol} launched ${new Date(c.launchedAt).toISOString()}, ${c.n} trades, ${stats.hypeCoins} coins and ${ids.size} wallets loaded`);
  console.log(
    `hour one price ${info.h1Price}, runner at ${Number.isFinite(info.runnerAt) ? `${((info.runnerAt - c.launchedAt) / HOUR).toFixed(1)}h after launch` : "never"}`,
  );

  const st = new CoinState(c);
  const cad = P.CADENCE_H * HOUR;
  let firstPass: number | null = null;
  let firstRoundPass: number | null = null;
  const rows: string[] = [];
  for (let h = 1; h <= maxH; h++) {
    const T = Math.floor(c.launchedAt / HOUR) * HOUR + h * HOUR;
    if (T > end) break;
    world.W.advanceTo(T);
    st.advance(T);
    const f = coinFeatures(st, T, { wallets: world.W, P, peers: world.bySymbol.get(normSymbol(c.symbol)) });
    const fails = risingGateFails(f, P);
    const isRound = T % cad === 0;
    if (fails.length === 0 && firstPass === null) firstPass = T;
    if (fails.length === 0 && isRound && firstRoundPass === null) firstRoundPass = T;
    rows.push(
      [
        f.ageH.toFixed(1).padStart(5),
        isRound ? "R" : " ",
        String(f.buyers6h).padStart(5),
        String(f.holdersAtT).padStart(6),
        f.mcapHype.toFixed(0).padStart(7),
        (f.top10Share * 100).toFixed(0).padStart(4) + "%",
        (f.creatorSoldFrac * 100).toFixed(0).padStart(4) + "%",
        (f.sniperEarlyShare * 100).toFixed(0).padStart(4) + "%",
        (f.bundleShare * 100).toFixed(1).padStart(5) + "%",
        (f.washShare * 100).toFixed(0).padStart(4) + "%",
        String(f.finderBuyers).padStart(4),
        risingScore(f, P).toFixed(1).padStart(7),
        fails.length ? fails.map((x) => x.gate).join(",") : "PASS",
      ].join(" "),
    );
  }
  console.log("  ageH R b6h  holders  mcapH top10 crSold snipe bundle  wash fndr   score gates");
  for (const r of rows) console.log(r);
  const rel = (t: number | null) => (t === null ? "never" : `${((t - c.launchedAt) / HOUR).toFixed(1)}h after launch (${new Date(t).toISOString()})`);
  console.log(`first hour passing every Rising gate: ${rel(firstPass)}`);
  console.log(`first round (every ${P.CADENCE_H}h) passing every Rising gate: ${rel(firstRoundPass)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
