// Runs the preregistered grid in docs/replay/PREREG-early-entry.md on the train half only.
// Every run is appended to replay/runs.jsonl. Prints the winner by the preregistered rule.
import { execSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Params, WalletIds, withParams } from "../../engine/src/index.ts";
import { loadCoins, loadFunding } from "../../engine/src/load.ts";
import { type Period, makeWorld, runDowser, runRandomLaunches, runTopMcap } from "./sim.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "cache");
const git = (c: string) => { try { return execSync(`git ${c}`, { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return ""; } };

const grid: Partial<Params>[] = [];
for (const a of [0.5, 1, 2])
  for (const dd of [0.7, 1.0])
    for (const b of [3, 8])
      for (const m of [60, 150])
        for (const core of [{ CORE_SLOTS: 0 }, { CORE_SLOTS: 4, CORE_TOTAL_WEIGHT: 0.3 }])
          for (const rs of [6, 12])
            grid.push({ RISING_MIN_AGE_H: a, DROP_DRAWDOWN: dd, DROP_MIN_BUYERS6H: b, DROP_MIN_MCAP_HYPE: m, ...core, RISING_SLOTS: rs });

const uni = JSON.parse(readFileSync(join(CACHE, "_universe.json"), "utf8"));
const start = Math.min(...uni.coins.map((c: { launchedAt: number }) => c.launchedAt));
const end = uni.pulledAt;
const mid = start + Math.floor((end - start) / 2);
const period: Period = { start, end: mid };
const ids = new WalletIds();
const { coins, stats } = await loadCoins(CACHE, ids, { end: mid });
const fund = await loadFunding(CACHE, ids, mid);
const base = withParams();
const w0 = makeWorld(coins, base, ids.size, fund?.funding);
const top = runTopMcap(w0, period, base.MAX_COINS).metrics;
const random = runRandomLaunches(w0, period, 200, 20261219).metrics;
const commit = git("rev-parse HEAD");
const dirty = git("status --porcelain").length > 0;
const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
console.log(`train ${stats.hypeCoins} coins. top x${top.finalMultiple.toFixed(3)} dd ${(top.maxDrawdown * 100).toFixed(0)}%  random x${random.finalMultiple.toFixed(3)} dd ${(random.maxDrawdown * 100).toFixed(0)}%`);

const rows: { i: number; over: Partial<Params>; m: ReturnType<typeof runDowser>["metrics"] }[] = [];
grid.forEach((over, i) => {
  const P = withParams(over);
  const world = makeWorld(coins, P, ids.size, fund?.funding);
  const m = runDowser(world, period).metrics;
  rows.push({ i, over, m });
  appendFileSync(join(ROOT, "runs.jsonl"), JSON.stringify({
    runId: `grid-${stamp}-${i}`, at: new Date().toISOString(), commit, dirty, split: "train", kind: "grid-early-entry",
    prereg: "docs/replay/PREREG-early-entry.md", paramsOverride: over, params: P,
    metrics: { dowser: m, topMcap: top, randomLaunches: random },
  }) + "\n");
});
const ok = rows.filter((r) => r.m.maxDrawdown <= 0.6);
const best = Math.max(...ok.map((r) => r.m.finalMultiple));
const tied = ok.filter((r) => r.m.finalMultiple >= best - 0.05).sort((a, b) => a.m.adds - b.m.adds);
const show = (r: (typeof rows)[0]) => `#${r.i} x${r.m.finalMultiple.toFixed(3)} dd ${(r.m.maxDrawdown * 100).toFixed(0)}% adds ${r.m.adds} died ${r.m.addedThatDied} runners ${r.m.runnersCaught}/${r.m.runnersInPeriod} cost ${r.m.costPaid.toFixed(3)} ${JSON.stringify(r.over)}`;
console.log("\ntop 10 by final multiple:");
[...rows].sort((a, b) => b.m.finalMultiple - a.m.finalMultiple).slice(0, 10).forEach((r) => console.log(show(r)));
console.log(`\n${ok.length}/${rows.length} pass the 60% drawdown limit`);
if (tied.length) { console.log("WINNER " + show(tied[0])); mkdirSync(join(ROOT, "results"), { recursive: true }); writeFileSync(join(ROOT, "results", `grid-${stamp}-winner.json`), JSON.stringify({ winner: tied[0], top, random, rows }, null, 1)); }
else console.log("NO WINNER: no run passes the drawdown limit");
