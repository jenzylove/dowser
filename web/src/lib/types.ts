// Shapes of what the keeper publishes, copied from keeper/src/feed.ts.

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

export interface FeedRule {
  checkMs: number;
  buyers: number;
  maxPx: number;
  tp: number;
  sl: number;
  trail: number;
  holdMs: number;
}

export interface FeedState {
  generatedAt: number;
  mode: 'live' | 'watch'; // watch: the keeper judges every launch but sends nothing
  /** When Montra's launch list last answered the bot. Without it the bot cannot see launches. */
  montraOkAt?: number;
  startedAt: number;
  chainId: 99901;
  contracts: { vault: string; desk: string; lineage: string; recorder: string };
  round: number;
  composite: string;
  vault: { supply: string; navHype: number; cashHype: number; idleHype: number };
  /** The Montra basket resting money sits in. Absent while the vault holds none. */
  reserve?: { token: string; symbol: string; name: string; tokens: number; price: number; valueHype: number };
  /** Every Montra basket the vault rests in. The first is the same as `reserve`. */
  reserves?: { token: string; symbol: string; name: string; tokens: number; price: number; valueHype: number }[];
  /** Rotation of resting money between Montra's own composites. Absent while it is off. */
  rotation?: FeedRotation;
  positions: FeedPosition[];
  recording: FeedRecording[];
  /** The newest launches the bot has seen and where each stands. `buyers` is the count at the first look. */
  seen?: { token: string; symbol: string; launchedAt: number; stage: 'new' | 'recording' | 'queued' | 'done'; buyers?: number }[];
  /** The first look at a launch: how long after launch, and how many buyers keep it on the list. */
  firstLook?: { atMs: number; buyers: number };
  rule: FeedRule;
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
  kind: 'buy' | 'sell' | 'rest' | 'leave' | 'trial buy' | 'trial sell';
  token: string;
  symbol: string;
  hype: number; // spent on a buy, raised on a sell
  mult?: number; // sell only: raised / spent
  reason?: string; // sell: target, floor, trail, time; rest and leave: why the vault moved, in words
  parts?: { symbol: string; side: 'bought' | 'sold'; hype: number }[]; // a rest across several baskets: what it sold and bought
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
}

/** Static research results, /data/proof.json. Multiples like 1.049; wins and under1 are fractions. */
export interface ProofRow {
  fill: string;
  trades: number;
  mean: number;
  median: number;
  wins: number;
  lo: number;
  hi: number;
  under1: number;
}

export interface ProofWeek {
  name: string;
  dates: string;
  role: 'tuned on' | 'sealed test';
  launches: number;
  pulled: number;
  rows: ProofRow[];
}

export interface Proof {
  rule: FeedRule;
  method: string[];
  weeks: ProofWeek[];
  verdict: string;
  buyCheck: { bound: string; rows: { week: string; allowed: number; total: number; meanAllowed: number }[] };
  trial: { note: string; txs: { label: string; tx: string }[] };
  misses: { title: string; body: string }[];
  docs: { label: string; href: string }[];
  dead?: { week: string; launches: number; mean: number }[];
  second?: { trades: number; inside: number; dead: number; deadConfirmed: number; note: string };
  quiet?: { name: string; dates: string; launches: number; pulled: number; trades: number; mean: number; median: number; note: string };
  exit?: { tx: string; note: string };
}
