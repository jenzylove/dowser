export interface Evidence {
  holders?: number;
  buyers6h?: number;
  finders?: number;
  snipersShare?: number;
  bundleShare?: number;
  top10Share?: number;
  creatorSoldFrac?: number;
  mcapHype?: number;
  changeSinceEntry?: number;
}

export interface BasketCoin {
  address: string;
  symbol: string;
  name?: string;
  imageUrl?: string;
  layer: 'core' | 'rising';
  weight: number;
  enteredRound?: number;
  enteredAt?: number;
  reason: string;
  evidence: Evidence;
}

export interface WatchCoin {
  address: string;
  symbol: string;
  name?: string;
  imageUrl?: string;
  reason: string;
  evidence: Evidence;
}

export interface State {
  generatedAt: number;
  chainId: number;
  contracts: { vault: string; lineage: string; recorder: string; factory: string; zap: string };
  round: number;
  composite: string;
  nextCheckAt: number;
  basket: BasketCoin[];
  watching: WatchCoin[];
  vault: { totalSupply: string; compositeHeld: string; navHype: number; holders: number };
  stale?: boolean;
}

export interface Move { symbol: string; address: string; reason: string }
export interface Trim extends Move { from: number; to: number }

export interface Round {
  round: number;
  at: number;
  composite: string;
  createTx?: string | null;
  rollTx?: string | null;
  added: Move[];
  dropped: Move[];
  trimmed: Trim[];
  turnover?: number;
  navBeforeHype?: number;
  navAfterHype?: number;
  costHype?: number;
  waiting?: boolean;
  waitReason?: string;
  reason?: string;
}

export interface Metrics {
  finalMultiple: number;
  maxDrawdown: number;
  rounds: number;
  adds: number;
  drops: number;
  costPaid: number;
  runnersInPeriod: number;
  runnersCaught: number;
  runnersMissed: number;
  addedThatDied: number;
}

export interface ProofRun {
  runId: string;
  at: string;
  commit?: string;
  split: string;
  period: { start: string; end: string; splitAt?: string };
  params: Record<string, number>;
  note?: string;
  data?: Record<string, number>;
  baselineSetup?: { topMcapN?: number; randomSeeds?: number };
  dowser: {
    metrics: Metrics;
    path: [number, number][];
    caught?: { address: string; symbol: string; firstHeld?: number; runnerAt?: number }[];
    missed?: { address: string; symbol: string; launchedAt?: number; runnerAt?: number; reasons?: [string, number][] }[];
    died?: { address: string; symbol: string; addedAt?: number; why?: string }[];
  };
  baselines: {
    topMcap?: { metrics: Metrics; path: [number, number][] };
    randomLaunches?: { metrics: Metrics; path: [number, number][]; perSeedFinal?: number[] };
  };
}
