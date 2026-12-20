// Replay runner. Usage: npm run replay -- [--split train|test|full] [--params '{"CADENCE_H":6}'] [--note text]
// --dry prints only and writes nothing (for code smoke tests, not results).
// Writes replay/results/<runId>.json and appends one line to replay/runs.jsonl. Runs are never deleted.

import { execSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, type Params, WalletIds, withParams } from "../../engine/src/index.ts";
import { loadCoins, loadFunding } from "../../engine/src/load.ts";
import { type Period, makeWorld, runDowser, runRandomLaunches, runTopMcap } from "./sim.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const CACHE = join(ROOT, process.env.CACHE_DIR ?? "cache");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function git(cmd: string): string {
  try {
    return execSync(`git ${cmd}`, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

const RANDOM_SEEDS = 200;
const RANDOM_BASE_SEED = 20261219;

async function main() {
  const t0 = Date.now();
  const split = (arg("split") ?? "train") as "train" | "test" | "full";
  const over = arg("params") ? (JSON.parse(arg("params")!) as Partial<Params>) : {};
  const P = withParams(over);
  const note = arg("note") ?? "";
  const dry = process.argv.includes("--dry");

  // The period is fixed by the universe list, not by how much of the cache is filled.
  // An on-chain scan has no universe list: pass --start and --end (ISO) and the split covers that window.
  let start: number, end: number, universeCoins = 0;
  if (arg("start") && arg("end")) {
    start = Date.parse(arg("start")!);
    end = Date.parse(arg("end")!);
  } else {
    const uni = JSON.parse(readFileSync(join(CACHE, "_universe.json"), "utf8")) as { pulledAt: number; coins: { launchedAt: number }[] };
    start = Math.min(...uni.coins.map((c) => c.launchedAt));
    end = uni.pulledAt;
    universeCoins = uni.coins.length;
  }
  const mid = start + Math.floor((end - start) / 2);
  const period: Period =
    split === "train" ? { start, end: mid } : split === "test" ? { start: mid, end } : { start, end };

  // Load only up to the end of the period, so nothing later can leak in.
  const ids = new WalletIds();
  const maxFiles = arg("files") ? Number(arg("files")) : undefined;
  const { coins, stats } = await loadCoins(CACHE, ids, { end: period.end, maxFiles });
  const tLoad = Date.now();
  console.log(`loaded ${stats.hypeCoins} HYPE coins (${stats.files} files, ${stats.skippedOtherQuote} other quote, ${stats.failed.length} unreadable), ${stats.trades} trades, ${ids.size} wallets in ${((tLoad - t0) / 1000).toFixed(1)}s`);

  // Funding is read after the coins so funder wallets get ids too.
  const fund = await loadFunding(CACHE, ids, period.end);
  console.log(
    fund
      ? `funding: ${fund.stats.wallets} wallets, ${fund.stats.coins} coins, ${fund.stats.edges} transfers (${fund.stats.lookbackH}h lookback)`
      : "funding: none cached, so no bundles are found",
  );
  const world = makeWorld(coins, P, ids.size, fund?.funding);
  console.log(`wallet index built in ${((Date.now() - tLoad) / 1000).toFixed(1)}s`);

  const tSim = Date.now();
  const dowser = runDowser(world, period);
  const top = runTopMcap(world, period, P.MAX_COINS);
  const random = runRandomLaunches(world, period, RANDOM_SEEDS, RANDOM_BASE_SEED);
  world.W.advanceTo(period.end);
  const classes = { findersAtEnd: world.W.finderCount(), snipersAtEnd: world.W.sniperCount() };
  console.log(`simulated in ${((Date.now() - tSim) / 1000).toFixed(1)}s`);

  const commit = git("rev-parse HEAD");
  const dirty = git("status --porcelain").length > 0;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const runId = `${split}-${stamp}-${commit.slice(0, 7) || "nogit"}`;
  const isDefault = Object.keys(over).length === 0;

  const data = {
    cacheFiles: stats.files,
    hypeCoins: stats.hypeCoins,
    otherQuoteSkipped: stats.skippedOtherQuote,
    unreadable: stats.failed.length,
    universeCoins,
    cacheDir: process.env.CACHE_DIR ?? "cache",
    trades: stats.trades,
    wallets: ids.size,
    ...classes,
  };
  const iso = (t: number) => new Date(t).toISOString();
  const result = {
    runId,
    at: iso(Date.now()),
    commit,
    dirty,
    split,
    period: { start: iso(period.start), end: iso(period.end), splitAt: iso(mid) },
    params: P,
    paramsOverride: over,
    preregisteredDefaults: isDefault,
    note,
    data,
    baselineSetup: { topMcapN: P.MAX_COINS, randomSeeds: RANDOM_SEEDS, randomBaseSeed: RANDOM_BASE_SEED },
    dowser,
    baselines: { topMcap: top, randomLaunches: { metrics: random.metrics, path: random.path, perSeedFinal: random.perSeedFinal } },
    runtimeSec: (Date.now() - t0) / 1000,
  };
  if (dry) {
    console.log(`dry run on ${stats.hypeCoins} coins, nothing written`);
    return;
  }
  mkdirSync(join(ROOT, "results"), { recursive: true });
  const file = join(ROOT, "results", `${runId}.json`);
  writeFileSync(file, JSON.stringify(result));

  const line = {
    runId,
    at: result.at,
    commit,
    dirty,
    split,
    period: result.period,
    params: P,
    paramsOverride: over,
    preregisteredDefaults: isDefault,
    note,
    data,
    metrics: { dowser: dowser.metrics, topMcap: top.metrics, randomLaunches: random.metrics },
    resultFile: `replay/results/${runId}.json`,
    runtimeSec: result.runtimeSec,
  };
  appendFileSync(join(ROOT, "runs.jsonl"), JSON.stringify(line) + "\n");

  const show = (name: string, m: typeof dowser.metrics) =>
    console.log(
      `${name.padEnd(16)} x${m.finalMultiple.toFixed(3)}  maxDD ${(m.maxDrawdown * 100).toFixed(1)}%  rounds ${m.rounds}  adds ${m.adds.toFixed(1)}  drops ${m.drops}  cost ${m.costPaid.toFixed(3)}  runners ${m.runnersCaught.toFixed(1)}/${m.runnersInPeriod}  died ${m.addedThatDied.toFixed(1)}`,
    );
  console.log(`run ${runId}  ${split}  ${result.period.start} to ${result.period.end}`);
  show("dowser", dowser.metrics);
  show("top by mcap", top.metrics);
  show("random launches", random.metrics);
  console.log(`evaluations ${dowser.evaluations}, results in ${file}`);
  if (JSON.stringify(P) !== JSON.stringify(DEFAULTS)) console.log("params differ from the preregistered defaults");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
