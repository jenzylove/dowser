// What the keeper publishes for the website, and the tiny server that serves it.
// GET /state.json, /rounds.json, /checks.json  (CORS open, no cache)
import { createServer } from "node:http";

export interface FeedPosition {
  token: string;
  symbol: string;
  entryAt: number; // ms
  entryPrice: number; // HYPE per token, fees in
  price: number; // spot now
  peak: number;
  spendHype: number;
  valueHype: number; // tokens held times spot
  mult: number; // price / entryPrice
  exitLine: number; // peak * 0.7: the trailing stop
  target: number; // entryPrice * 5
  floor: number; // entryPrice * 0.5
  endsAt: number; // entryAt + 6 h
}

export interface FeedRecording {
  token: string;
  symbol: string;
  launchedAt: number;
  buyers: number; // at the screen
}

export interface FeedState {
  generatedAt: number;
  mode: "live" | "watch"; // watch: the keeper judges every launch but sends nothing
  /** When Montra's launch list last answered the bot, 0 if not since the bot started. Without it the bot cannot see launches. */
  montraOkAt?: number;
  startedAt: number;
  chainId: 99901;
  contracts: { vault: string; desk: string; lineage: string; recorder: string };
  round: number;
  composite: string;
  vault: { supply: string; navHype: number; cashHype: number; idleHype: number };
  /** The Montra basket resting money sits in, valued at its pool price. Absent while the vault holds none. */
  reserve?: { token: string; symbol: string; name: string; tokens: number; price: number; valueHype: number };
  /** Every Montra basket the vault rests in, each valued at its pool price. One entry unless the spread is on. */
  reserves?: { token: string; symbol: string; name: string; tokens: number; price: number; valueHype: number }[];
  /** Rotation of resting money between Montra's own composites. Absent while it is off. */
  rotation?: FeedRotation;
  positions: FeedPosition[];
  recording: FeedRecording[];
  /** The newest launches the bot has seen and where each stands. `buyers` is the count at the first look. */
  seen?: { token: string; symbol: string; launchedAt: number; stage: 'new' | 'recording' | 'queued' | 'done'; buyers?: number }[];
  /** The first look at a launch: how long after launch, and how many buyers keep it on the list. */
  firstLook?: { atMs: number; buyers: number };
  rule: { checkMs: number; buyers: number; maxPx: number; tp: number; sl: number; trail: number; holdMs: number };
  counts: { launches: number; recorded: number; checked: number; passed: number; bought: number; sold: number; since: number };
}

export interface FeedRotation {
  target: string; // the composite resting money goes to
  lastLook: number; // ms, 0 before the first
  nextLook: number;
  lastWhy: string; // the last decision, in words
  candidates: { asset: string; symbol: string; name: string; premiumBps: number | null; depthHype: number; healthy: boolean; why: string }[];
}

/** One desk step on chain. */
export interface FeedRound {
  round: number;
  at: number;
  kind: "buy" | "sell" | "rest" | "leave" | "trial buy" | "trial sell";
  token: string;
  symbol: string;
  hype: number; // spent on a buy, raised on a sell
  mult?: number; // sell only: raised / spent
  reason?: string; // sell: target, floor, trail, time; rest and leave: why the vault moved, in words
  /** rest across several baskets: what was bought and sold in the one step */
  parts?: { symbol: string; side: "bought" | "sold"; hype: number }[];
  tx: string;
}

/** One two minute check, pass or not. */
export interface FeedCheck {
  at: number;
  token: string;
  symbol: string;
  buyers: number;
  px: number | null; // last price over first trade at two minutes
  pass: boolean;
  why: string;
  v?: number; // 3: judged with trades in chain order, read back to the launch
}

export function serve(port: number, get: (name: string) => unknown | undefined) {
  createServer((req, res) => {
    const name = (req.url ?? "/").split("?")[0].replace(/^\//, "").replace(/\.json$/, "");
    const body = get(name);
    const head = { "access-control-allow-origin": "*", "cache-control": "no-store", "content-type": "application/json" };
    if (req.method === "OPTIONS") return res.writeHead(204, head).end();
    if (name === "" || name === "health") return res.writeHead(200, head).end(JSON.stringify({ ok: true }));
    if (body === undefined) return res.writeHead(404, head).end(JSON.stringify({ error: "not found" }));
    res.writeHead(200, head).end(JSON.stringify(body));
  }).listen(port);
}
