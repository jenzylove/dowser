// The fast keeper. Watches Montra launches, records prices on busy ones, applies the tested entry rule at two
// minutes, buys through the desk, and sells on the tested exit rule within seconds. Every action and every
// rejection goes to keeper/out/events.jsonl; open positions persist in keeper/out/state.json.
//
//   KEEPER_PRIVATE_KEY=... npx tsx keeper/src/main.ts            live
//   DRY=1 npx tsx keeper/src/main.ts                             watch and judge, send nothing
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatEther, getAddress, type Address, type Hex } from "viem";
import { coinOf, coinRecipients, isCash, poke, pub, sendStep, spots, vaultHoldings, waitTx, wallet, LIVE, roundCount, type Wallet } from "./chain.ts";
import { buyersOf, firstLook, LOOK, pendingTxs, withRealBuyers } from "./look.ts";
import { composites, launchedAt, newLaunches, tradesUntil, type Launch } from "./montra.ts";
import { hypeForTokens, isReserve, keyFor, LAUNCH_HOOK, launchKey, planBuy, planRest, planSell, planSpread, spreadDue, poolId, priceOf, RESERVE, RESERVES, reserveOf, REST_BPS, WHYPE, type Coin, type Holding, type PoolKey, type Reserve } from "./plan.ts";
import { candidates, decide, ROTATE, type Candidate } from "./rotate.ts";
import { checkEntry, checkExit, RULE, type ExitReason, type Position, type Trade } from "./rule.ts";
import { serve, type FeedCheck, type FeedRound, type FeedRotation, type FeedState } from "./feed.ts";

const OUT = process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "out");
mkdirSync(OUT, { recursive: true });
const EVENTS = join(OUT, "events.jsonl");
const STATE = join(OUT, "state.json");

const DRY = process.env.DRY === "1";
const POKE_EVERY = 10_000;
const API_LAG = 2_000; // wait past the check for the API to catch up
const GIVE_UP = 150_000; // a buy not done by then is skipped
// Between launches, resting money sits in the reserve (RESERVE=1 turns it on).
const REST = process.env.RESERVE === "1";
const REST_LOW = 3500n; // top the reserve up once it is under this share of resting money, in bps
const REST_WARM = 75_000; // record the reserve's pool this long before buying it
const REST_LOOK = 10 * 60_000; // how often a full reserve is looked at again
// Resting money moves between Montra's own composites by the tested rule (ROTATE=1, needs RESERVE=1). Off by default.
// Resting money spread across all of Montra's deep composites in equal parts (SPREAD=1, needs RESERVE=1). Tested in
// docs/replay/PREREG-rotation.md, addendum three. With it on, the one composite rotation is off.
const SPREAD = REST && process.env.SPREAD === "1";
const ROT = REST && !SPREAD && process.env.ROTATE === "1";

interface Held extends Position {
  symbol: string;
  key: PoolKey;
  id: Hex;
  spend: string;
  tokens: string;
}
interface Watch {
  l: Launch;
  key: PoolKey;
  id: Hex;
  stage: "new" | "recording" | "queued" | "done";
  buyers?: number;
  lookAt?: number; // ms after launch of the next look
}

type Counts = FeedState["counts"];
const startedAt = Date.now();
const state: {
  positions: Record<string, Held>;
  counts: Counts;
  rounds: FeedRound[];
  checks: FeedCheck[];
  restTarget?: string; // the composite resting money goes to; Bedrock until the rotation picks another
  rotLook?: number; // ms of the last rotation look
  rotWhy?: string;
  moveWhy?: string; // the reason for the rotation in progress, put on the rest step that completes it
  rotCands?: Candidate[];
} = {
  positions: {},
  counts: { launches: 0, recorded: 0, checked: 0, passed: 0, bought: 0, sold: 0, since: startedAt },
  rounds: [],
  checks: [],
  ...(existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {}),
};
const save = () => writeFileSync(STATE, JSON.stringify(state));
// The saved checks are the record: counters never fall behind them after a restart.
state.counts.checked = Math.max(state.counts.checked, state.checks.length);
state.counts.passed = Math.max(state.counts.passed, state.checks.filter((c) => c.pass).length);
// A redeploy stops the process: keep the counters it had.
setInterval(save, 60_000);
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    try {
      save();
    } finally {
      process.exit(0);
    }
  });
const watching = new Map<string, Watch>();
const lc = (a: string) => a.toLowerCase();

function log(kind: string, data: Record<string, unknown> = {}) {
  const e = { t: Date.now(), kind, ...data };
  appendFileSync(EVENTS, JSON.stringify(e, (_, v) => (typeof v === "bigint" ? v.toString() : v)) + "\n");
  console.log(new Date().toISOString().slice(11, 19), kind, JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
}

const w: Wallet | null = DRY ? null : wallet(process.env.KEEPER_PRIVATE_KEY as Hex);
if (!DRY && !process.env.KEEPER_PRIVATE_KEY) throw new Error("KEEPER_PRIVATE_KEY missing");

/** The composite resting money goes to now. */
const target = (): Reserve => (state.restTarget && reserveOf(state.restTarget)) || RESERVE;
const restId = () => poolId(target().key);

// ---------------------------------------------------------------- discovery and screening

let montraOkAt = 0; // when Montra's launch list last answered
async function discover() {
  const now = Date.now();
  const launches = await newLaunches();
  montraOkAt = Date.now();
  for (const l of launches) {
    const a = lc(l.address);
    if (watching.has(a) || state.positions[a] || now - l.launchedAt > RULE.checkMs) continue;
    const key = launchKey(getAddress(l.address));
    const id = poolId(key);
    if (!l.native || lc(id) !== lc(l.poolId)) {
      watching.set(a, { l, key, id, stage: "done" });
      log("skip", { coin: l.symbol, token: a, why: l.native ? "pool is not a standard launch pool" : "not quoted in HYPE" });
      continue;
    }
    watching.set(a, { l, key, id, stage: "new" });
    state.counts.launches++;
    log("launch", { coin: l.symbol, token: a, age: now - l.launchedAt });
  }
}

/** Trades with each buy the feed still credits to a router credited to its real buyers, read from the chain. */
async function realTrades(token: Address, trades: Trade[]): Promise<{ trades: Trade[]; read: number }> {
  const txs = pendingTxs(trades);
  if (txs.length === 0) return { trades, read: 0 };
  const got = await coinRecipients(token, txs, [LIVE.poolManager, LAUNCH_HOOK]);
  return { trades: withRealBuyers(trades, got), read: got.size };
}

async function screen(x: Watch) {
  const age = Date.now() - x.l.launchedAt;
  const fed = await tradesUntil(x.l.address, Date.now());
  const { trades, read } = await realTrades(x.l.address, fed.trades);
  const buyers = buyersOf(trades);
  x.buyers = buyers;
  const next = firstLook(buyers, age);
  const at = { coin: x.l.symbol, token: lc(x.l.address), buyers, feedBuyers: buyersOf(fed.trades), readFromChain: read, ageMs: age };
  if (next === "record") {
    x.stage = "recording";
    state.counts.recorded++;
    log("recording", at);
  } else if (next === "wait") {
    x.lookAt = LOOK.last;
    log("look", { ...at, again: LOOK.last });
  } else {
    x.stage = "done";
    log("drop", { ...at, why: `${buyers} buyers by ${Math.round(age / 1000)} s, under ${LOOK.buyers}` });
  }
}

let lastPoke = 0;
async function pokeAll() {
  const ids = [...watching.values()].filter((x) => x.stage === "recording" || x.stage === "queued").map((x) => x.id);
  // the reserve's pool is recorded while it warms up, and alongside any launch being recorded
  if (REST && (restWarm || ids.length)) ids.push(...(SPREAD ? RESERVES.map((r) => poolId(r.key)) : [restId()]));
  if (ids.length === 0 || Date.now() - lastPoke < POKE_EVERY) return;
  lastPoke = Date.now();
  if (DRY) return;
  try {
    await poke(w!, ids);
  } catch (e) {
    log("error", { during: "poke", message: short(e) });
  }
}

// Checks saved before trades were read in chain order are judged again from the coin's real trades, once.
async function recheck() {
  for (const c of state.checks) {
    if (c.v === 3) continue;
    try {
      const L = await launchedAt(c.token);
      if (!L) continue;
      // an old launch can have thousands of trades since: page all the way back to its first two minutes
      const { trades } = await tradesUntil(c.token as Address, L + RULE.checkMs, 400);
      const r = checkEntry(L, trades);
      if (!r.firstPrice) continue; // nothing read: leave the record as it is and try again next start
      const was = c.pass;
      Object.assign(c, { buyers: r.buyers, px: r.lastPrice / r.firstPrice, pass: r.pass, why: r.reason, v: 3 });
      if (was !== r.pass) state.counts.passed += r.pass ? 1 : -1;
      log("recheck", { coin: c.symbol, token: c.token, pass: r.pass, buyers: r.buyers, px: c.px, was });
    } catch (e) {
      log("error", { during: "recheck", message: short(e) });
    }
  }
  save();
}

async function judge(x: Watch) {
  const T = x.l.launchedAt + RULE.checkMs;
  const fed = await tradesUntil(x.l.address, T);
  const { trades, read } = await realTrades(x.l.address, fed.trades);
  const newest = fed.newest;
  const r = checkEntry(x.l.launchedAt, trades);
  log("check", { coin: x.l.symbol, token: lc(x.l.address), pass: r.pass, buyers: r.buyers, feedBuyers: buyersOf(fed.trades.filter((t) => t.t <= T)), readFromChain: read, px: r.firstPrice ? r.lastPrice / r.firstPrice : null, why: r.reason, apiLagMs: Date.now() - newest });
  state.counts.checked++;
  state.checks.unshift({ at: Date.now(), token: lc(x.l.address), symbol: x.l.symbol, buyers: r.buyers, px: r.firstPrice ? r.lastPrice / r.firstPrice : null, pass: r.pass, why: r.reason, v: 3 });
  state.checks.length = Math.min(state.checks.length, 500);
  if (r.pass) {
    state.counts.passed++;
    x.stage = "queued";
    queue.push({ kind: "buy", token: lc(x.l.address) });
  } else {
    x.stage = "done";
  }
  save();
}

// ---------------------------------------------------------------- the desk queue: sells first, one at a time

type Job = { kind: "buy"; token: string } | { kind: "sell"; token: string; reason: ExitReason; price: number } | { kind: "rest"; token: string } | { kind: "leave"; token: string; why: string };
const queue: Job[] = [];
let busy = false;

async function coinsFor(holdings: Holding[], extra?: { token: string; key: PoolKey; id: Hex }): Promise<Map<string, Coin>> {
  const m = new Map<string, Coin>();
  for (const h of holdings) {
    if (isCash(h.asset)) continue;
    const p = state.positions[lc(h.asset)];
    const key = p ? p.key : keyFor(getAddress(h.asset));
    m.set(lc(h.asset), await coinOf(key, p ? p.id : poolId(key)));
  }
  if (extra) m.set(extra.token, await coinOf(extra.key, extra.id));
  return m;
}

async function runJob(j: Job) {
  const v = await vaultHoldings();
  const round = (await roundCount()) + 1;
  if (j.kind === "sell") {
    const p = state.positions[j.token];
    const holdings = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
    if (!holdings.some((h) => isCash(h.asset))) holdings.push({ asset: WHYPE, amount: v.native });
    const coins = await coinsFor(holdings);
    const plan = planSell({ round, holdings, token: getAddress(j.token), coins });
    if (DRY) return log("would sell", { coin: p.symbol, reason: j.reason });
    const before = v.native;
    const { hash } = await sendStep(w!, plan);
    await waitTx(hash);
    const after = await vaultHoldings();
    const cashAfter = after.holdings.find((h) => isCash(h.asset))?.amount ?? 0n;
    const cashBefore = (v.holdings.find((h) => isCash(h.asset))?.amount ?? 0n) + before;
    const got = Number(formatEther(cashAfter - cashBefore));
    const mult = got / Number(p.spend);
    log("sell", { coin: p.symbol, token: j.token, reason: j.reason, hype: got, spent: Number(p.spend), mult, round, tx: hash });
    delete state.positions[j.token];
    state.counts.sold++;
    state.rounds.unshift({ round, at: Date.now(), kind: "sell", token: j.token, symbol: p.symbol, hype: got, mult, reason: j.reason, tx: hash });
    save();
    return;
  }

  if (j.kind === "rest" && SPREAD) {
    // every basket to an equal share, in one step: one new composite that holds them all
    const coins = await coinsFor(v.holdings);
    for (const r of RESERVES) if (!coins.has(lc(r.asset))) coins.set(lc(r.asset), await coinOf(r.key, poolId(r.key)));
    const why = spreadDue(v.holdings, coins) ?? undefined;
    const plan = planSpread({ round, holdings: v.holdings, coins, idle: v.native });
    if (DRY) return log("would rest", { buys: plan.buys.map((b) => b.symbol), sells: plan.sells.map((x) => x.symbol) });
    const { hash } = await sendStep(w!, plan);
    await waitTx(hash);
    const parts = [
      ...plan.sells.map((x) => ({ symbol: x.symbol, side: "sold" as const, hype: Number(formatEther(x.leastOut)) })),
      ...plan.buys.map((b) => ({ symbol: b.symbol, side: "bought" as const, hype: Number(formatEther(b.spend)) })),
    ];
    const opened = lc((await vaultHoldings()).round);
    state.rounds.unshift({ round, at: Date.now(), kind: "rest", token: opened, symbol: "SPREAD", hype: Number(formatEther(plan.spend)), reason: why, parts, tx: hash });
    save();
    return log("rest", { into: RESERVES.map((r) => r.symbol), parts, why, round, tx: hash });
  }

  if (j.kind === "rest") {
    const R = target();
    const coins = await coinsFor(v.holdings, { token: lc(R.asset), key: R.key, id: poolId(R.key) });
    const plan = planRest({ round, holdings: v.holdings, coins, reserve: R, idle: v.native });
    if (DRY) return log("would rest", { spend: formatEther(plan.spend) });
    const { hash } = await sendStep(w!, plan);
    await waitTx(hash);
    const nativeAfter = await pub.getBalance({ address: LIVE.vault });
    const paid = v.native + plan.unwrap - nativeAfter;
    const why = state.moveWhy;
    state.moveWhy = undefined;
    state.rounds.unshift({ round, at: Date.now(), kind: "rest", token: lc(R.asset), symbol: R.symbol, hype: Number(formatEther(paid)), reason: why, tx: hash });
    save();
    return log("rest", { into: R.symbol, hype: Number(formatEther(paid)), shares: formatEther(plan.tokensOut), round, tx: hash });
  }

  if (j.kind === "leave") {
    // the whole of one reserve back to cash, held to 98% of what its pool says it fetches
    const holdings = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
    if (!holdings.some((h) => isCash(h.asset))) holdings.push({ asset: WHYPE, amount: v.native });
    const R = reserveOf(j.token)!;
    const coins = await coinsFor(holdings);
    const plan = planSell({ round, holdings, token: R.asset, coins, floorBps: 9800, expectBps: 9950 });
    if (DRY) return log("would leave", { from: R.symbol, why: j.why });
    const cashBefore = (v.holdings.find((h) => isCash(h.asset))?.amount ?? 0n) + v.native;
    const { hash } = await sendStep(w!, plan);
    await waitTx(hash);
    const after = await vaultHoldings();
    const got = Number(formatEther((after.holdings.find((h) => isCash(h.asset))?.amount ?? 0n) - cashBefore));
    state.rounds.unshift({ round, at: Date.now(), kind: "leave", token: lc(R.asset), symbol: R.symbol, hype: got, reason: j.why, tx: hash });
    save();
    return log("leave", { from: R.symbol, hype: got, why: j.why, round, tx: hash });
  }

  const x = watching.get(j.token)!;
  if (Date.now() - x.l.launchedAt > GIVE_UP) {
    x.stage = "done";
    return log("skip", { coin: x.l.symbol, token: j.token, why: "buy window passed" });
  }
  const cash = (v.holdings.find((h) => isCash(h.asset))?.amount ?? 0n) + v.native;
  if (v.shares === 0n || cash === 0n) {
    x.stage = "done";
    return log("skip", { coin: x.l.symbol, token: j.token, why: "vault has no cash" });
  }
  const coins = await coinsFor(v.holdings, { token: j.token, key: x.key, id: x.id });
  const plan = planBuy({ round, holdings: v.holdings, token: getAddress(j.token), coins, openPositions: Object.keys(state.positions).length, idle: v.native });
  if (DRY) {
    x.stage = "done";
    return log("would buy", { coin: x.l.symbol, spend: formatEther(plan.spend) });
  }
  const { hash } = await sendStep(w!, plan);
  await waitTx(hash);
  const nativeAfter = await pub.getBalance({ address: LIVE.vault });
  const paid = v.native + plan.unwrap - nativeAfter;
  const entryPrice = Number(formatEther(paid)) / Number(formatEther(plan.tokensOut));
  state.positions[j.token] = {
    token: j.token,
    symbol: x.l.symbol,
    key: x.key,
    id: x.id,
    entryAt: Date.now(),
    entryPrice,
    peak: entryPrice,
    spend: formatEther(paid),
    tokens: formatEther(plan.tokensOut),
  };
  state.counts.bought++;
  state.rounds.unshift({ round, at: Date.now(), kind: "buy", token: j.token, symbol: x.l.symbol, hype: Number(formatEther(paid)), tx: hash });
  save();
  x.stage = "done";
  log("buy", { coin: x.l.symbol, token: j.token, hype: Number(formatEther(paid)), price: entryPrice, spot: priceOf(coins.get(j.token)!), round, tx: hash });
}

async function drain() {
  if (busy || queue.length === 0) return;
  busy = true;
  // sells first, then launch buys (they have a window), the reserve last
  const rank = { sell: 0, buy: 1, leave: 2, rest: 3 } as const;
  queue.sort((a, b) => rank[a.kind] - rank[b.kind]);
  const j = queue.shift()!;
  try {
    await runJob(j);
  } catch (e) {
    log("error", { during: j.kind, token: j.token, message: short(e) });
    // a sell is retried on the next price tick; a buy until its window closes
    if (j.kind === "buy" && watching.get(j.token)?.stage === "queued") queue.push(j);
  } finally {
    busy = false;
  }
}

// ---------------------------------------------------------------- the reserve

let restWarm = 0; // when recording of the reserve's pool began; 0 while not warming up
let restNext = 0; // not before this
/** When nothing is held and nothing is being recorded, top the reserve back up to its share. */
async function rest() {
  if (!REST || DRY || busy || queue.length) return;
  const active = Object.keys(state.positions).length > 0 || [...watching.values()].some((x) => x.stage === "recording" || x.stage === "queued");
  if (active) {
    restWarm = 0;
    return;
  }
  const now = Date.now();
  if (now < restNext) return;
  if (!restWarm && SPREAD) {
    const v = await vaultHoldings();
    const coins = new Map<string, Coin>();
    for (const r of RESERVES) coins.set(lc(r.asset), await coinOf(r.key, poolId(r.key)));
    const why = v.shares === 0n ? null : spreadDue(v.holdings, coins);
    if (!why) {
      restNext = now + REST_LOOK;
      return;
    }
    restWarm = now;
    return log("rest warm up", { into: RESERVES.map((r) => r.symbol), why });
  }
  if (!restWarm) {
    const v = await vaultHoldings();
    const cash = v.holdings.find((h) => isCash(h.asset))?.amount ?? 0n;
    const R = target();
    // a different reserve still held is left first, by the rotation
    if (v.holdings.some((h) => isReserve(h.asset) && h.amount > 0n && lc(h.asset) !== lc(R.asset))) {
      restNext = now + REST_LOOK;
      return;
    }
    const held = v.holdings.find((h) => lc(h.asset) === lc(R.asset))?.amount ?? 0n;
    const value = hypeForTokens(await coinOf(R.key, poolId(R.key)), held);
    if (v.shares === 0n || cash === 0n || (value * 10_000n) / (cash + value) >= REST_LOW) {
      restNext = now + REST_LOOK;
      return;
    }
    restWarm = now;
    return log("rest warm up", { into: R.symbol, cash: formatEther(cash), reserve: formatEther(value), target: Number(REST_BPS) / 100 });
  }
  if (now - restWarm >= REST_WARM) {
    restNext = now + REST_LOOK / 2;
    queue.push({ kind: "rest", token: SPREAD ? "spread" : lc(target().asset) });
    // recording goes on until the step lands
    setTimeout(() => (restWarm = 0), 30_000);
  }
}

// ---------------------------------------------------------------- the rotation

/** Once a day, while nothing is held or being bought, look at Montra's own composites and move resting money if the rule says so. */
async function rotate() {
  if (!ROT || busy || queue.length) return;
  const active = Object.keys(state.positions).length > 0 || [...watching.values()].some((x) => x.stage === "recording" || x.stage === "queued");
  if (active || restWarm) return;
  const now = Date.now();
  if (now - (state.rotLook || 0) < ROTATE.everyMs) return;
  const v = await vaultHoldings();
  if (v.shares === 0n) return;
  const held = v.holdings.find((h) => isReserve(h.asset) && h.amount > 0n)?.asset;
  const cands = candidates(await composites());
  const d = decide(held, cands);
  state.rotLook = now;
  state.rotCands = cands;
  log("rotation look", { held: held ? reserveOf(held)!.symbol : "none", move: d.move, why: d.why, candidates: cands.map((c) => ({ c: c.symbol, bps: c.premiumBps, depth: Number(c.depthHype.toFixed(1)), ok: c.healthy })) });
  if (!d.move) {
    state.rotWhy = d.why;
    save();
    return;
  }
  state.restTarget = d.to;
  state.rotWhy = d.why;
  state.moveWhy = d.why;
  save();
  // leave the old one first; the rest step then warms the new pool up and buys it
  if (d.from) queue.push({ kind: "leave", token: d.from, why: d.why });
  restNext = 0;
}

function rotationFeed(): FeedRotation | undefined {
  if (!ROT) return undefined;
  return {
    target: lc(target().asset),
    lastLook: state.rotLook || 0,
    nextLook: (state.rotLook || 0) + ROTATE.everyMs,
    lastWhy: state.rotWhy || "",
    candidates: state.rotCands || [],
  };
}

// ---------------------------------------------------------------- exits

async function exits() {
  const held = Object.values(state.positions);
  if (held.length === 0) return;
  const px = await spots(held.map((p) => p.id));
  held.forEach((p, i) => {
    if (px[i] === 0n || queue.some((j) => j.token === p.token)) return;
    const price = priceOf({ key: p.key, sqrtPriceX96: px[i] });
    const reason = checkExit(p, price, Date.now());
    if (reason) {
      log("exit", { coin: p.symbol, token: p.token, reason, price, entry: p.entryPrice, peak: p.peak });
      queue.push({ kind: "sell", token: p.token, reason, price });
    }
  });
  save();
}

// ---------------------------------------------------------------- loops

function short(e: unknown) {
  const m = e instanceof Error ? (e as any).shortMessage ?? e.message : String(e);
  return String(m).split("\n")[0].slice(0, 300);
}

function every(ms: number, f: () => Promise<void>) {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await f();
    } catch (e) {
      log("error", { during: f.name, message: short(e) });
    } finally {
      running = false;
    }
  }, ms);
}

async function tick() {
  const now = Date.now();
  for (const x of watching.values()) {
    const age = now - x.l.launchedAt;
    if (x.stage === "new" && age >= (x.lookAt ?? LOOK.at)) await screen(x);
    else if (x.stage === "recording" && age >= RULE.checkMs + API_LAG) await judge(x);
    if (x.stage === "done" && age > 10 * 60_000) watching.delete(lc(x.l.address));
  }
  await pokeAll();
}

// ---------------------------------------------------------------- the feed

let feed: FeedState | undefined;
async function buildFeed() {
  const v = await vaultHoldings();
  const held = Object.values(state.positions);
  const px = await spots(held.map((p) => p.id));
  const now = Date.now();
  const positions = held.map((p, i) => {
    const price = px[i] ? priceOf({ key: p.key, sqrtPriceX96: px[i] }) : p.entryPrice;
    const h = v.holdings.find((x) => lc(x.asset) === p.token);
    const tokens = h ? Number(formatEther(h.amount)) : Number(p.tokens);
    return {
      token: p.token, symbol: p.symbol, entryAt: p.entryAt, entryPrice: p.entryPrice, price, peak: Math.max(p.peak, price),
      spendHype: Number(p.spend), valueHype: tokens * price, mult: price / p.entryPrice,
      exitLine: Math.max(p.peak, price) * (1 - RULE.trail), target: p.entryPrice * RULE.tp, floor: p.entryPrice * RULE.sl, endsAt: p.entryAt + RULE.holdMs,
    };
  });
  const cash = Number(formatEther(v.holdings.find((h) => isCash(h.asset))?.amount ?? 0n));
  const idle = Number(formatEther(v.native));
  // every basket the vault rests in, at its pool price; the first is kept under `reserve` for older readers
  const reserves: NonNullable<FeedState["reserves"]> = [];
  for (const h of v.holdings) {
    const R = reserveOf(h.asset);
    if (!R || h.amount === 0n) continue;
    const [sp] = await spots([poolId(R.key)]);
    const price = sp ? priceOf({ key: R.key, sqrtPriceX96: sp }) : 0;
    const tokens = Number(formatEther(h.amount));
    reserves.push({ token: lc(R.asset), symbol: R.symbol, name: R.name, tokens, price, valueHype: tokens * price });
  }
  reserves.sort((a, b) => RESERVES.findIndex((r) => lc(r.asset) === a.token) - RESERVES.findIndex((r) => lc(r.asset) === b.token));
  const reserve: FeedState["reserve"] = reserves[0];
  const restValue = reserves.reduce((a, r) => a + r.valueHype, 0);
  feed = {
    generatedAt: now,
    mode: DRY ? "watch" : "live",
    montraOkAt, // 0 until Montra first answers
    startedAt,
    chainId: 99901,
    contracts: { vault: LIVE.vault, desk: LIVE.desk, lineage: LIVE.lineage, recorder: LIVE.recorder },
    round: await roundCount(),
    composite: v.round,
    vault: { supply: formatEther(v.supply), navHype: cash + idle + restValue + positions.reduce((a, p) => a + p.valueHype, 0), cashHype: cash, idleHype: idle },
    reserve,
    reserves: reserves.length ? reserves : undefined,
    rotation: rotationFeed(),
    positions,
    recording: [...watching.values()]
      .filter((x) => x.stage === "recording" || x.stage === "queued")
      .map((x) => ({ token: lc(x.l.address), symbol: x.l.symbol, launchedAt: x.l.launchedAt, buyers: x.buyers ?? 0 })),
    // the newest launches and where each stands, so a holder can see the bot at work
    seen: [...watching.values()]
      .sort((a, b) => b.l.launchedAt - a.l.launchedAt)
      .slice(0, 8)
      .map((x) => ({ token: lc(x.l.address), symbol: x.l.symbol, launchedAt: x.l.launchedAt, stage: x.stage, buyers: x.buyers })),
    firstLook: { atMs: LOOK.at, buyers: LOOK.buyers },
    rule: RULE,
    counts: state.counts,
  };
}

serve(Number(process.env.PORT || 8787), (name) =>
  name === "state" ? feed : name === "rounds" ? state.rounds : name === "checks" ? state.checks : undefined,
);

log("start", { dry: DRY, reserve: REST ? (SPREAD ? RESERVES.map((r) => r.symbol) : target().symbol) : "off", rotation: ROT ? RESERVES.map((r) => r.symbol) : "off", vault: LIVE.vault, rule: RULE, positions: Object.keys(state.positions).length });
every(3000, async function discoverLoop() { await discover(); });
every(1000, async function tickLoop() { await tick(); });
every(1000, async function exitLoop() { await exits(); });
every(5000, async function restLoop() { await rest(); });
every(60_000, async function rotateLoop() { await rotate(); });
every(250, async function deskLoop() { await drain(); });
every(5000, async function feedLoop() { await buildFeed(); });
void recheck();
