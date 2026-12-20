// Every engine parameter, with defaults written before the first replay run.
// Reasoning for each default is in the comment beside it. None was tuned on outcomes.

export interface Params {
  // Rounds
  CADENCE_H: number;
  MIN_TURNOVER: number;

  // Runner (a coin)
  RUNNER_MULT: number;
  RUNNER_MIN_MCAP_HYPE: number;

  // Finder (a wallet)
  FINDER_MIN_RUNNERS: number;
  FINDER_EARLY_H: number;
  FINDER_EARLY_MULT: number;
  FINDER_MAX_SOLD_24H: number;

  // Sniper (a wallet)
  SNIPER_MIN_COINS: number;
  SNIPER_WINDOW_S: number;
  SNIPER_FLIP_MIN: number;
  SNIPER_FLIP_FRAC: number;
  SNIPER_RATE: number;

  // Bundle (a group of wallets)
  BUNDLE_LAUNCH_MIN: number;
  BUNDLE_FUND_WINDOW_H: number;
  BUNDLE_MIN_GROUP: number;
  BUNDLE_MIN_FUND_HYPE: number;
  BUNDLE_HUB_WALLETS: number;
  BUNDLE_HUB_NONCE: number;

  // Core
  CORE_MIN_AGE_D: number;
  CORE_MIN_BUYERS_DAY: number;
  CORE_MIN_MCAP_HYPE: number;
  CORE_SLOTS: number;
  CORE_KEEP_RANK: number;
  CORE_TOTAL_WEIGHT: number;

  // Rising
  RISING_MIN_AGE_H: number;
  RISING_MAX_AGE_H: number;
  RISING_SLOTS: number;
  G_BUYERS6H: number;
  G_CREATOR_SOLD: number;
  G_TOP10: number;
  G_BUNDLE: number;
  G_SNIPER: number;
  G_WASH: number;
  G_MIN_MCAP_HYPE: number;
  // Safety, not tuned: the vault refuses a hop more than 500 bps from TWAP, and a sell pays the pool fee
  // on top of slippage, so coins above this fee cannot be moved through the vault.
  G_MAX_FEE: number;
  // Entry needs at least this many finders (wallets that caught earlier runners early) holding the coin.
  G_MIN_FINDERS: number;
  G_MIN_VOL_LAUNCH: number; // HYPE traded since launch, entry only
  G_MAX_PRICE_VS_FIRST: number; // price over first trade price, entry only

  // Rising score
  W_FINDER: number;
  W_GROWTH: number;
  W_SNIPER: number;
  W_BUNDLE: number;

  // Rising weights
  PROBATION_W: number;
  GROW_STEP: number;
  RISING_CAP: number;
  ANY_CAP: number;

  // Drops
  DROP_FINDER_SELLERS: number;
  DROP_MIN_BUYERS6H: number;
  DROP_DRAWDOWN: number;
  DROP_CREATOR_SOLD: number;
  // A member is dead below this market cap. Entry needs G_MIN_MCAP_HYPE.
  DROP_MIN_MCAP_HYPE: number;

  // Basket size limit
  MAX_COINS: number;

  // Replay costs
  SLIPPAGE_BPS: number;
}

export const DEFAULTS: Params = {
  // A round at most every 4 hours: "at most every few hours" in the PRD.
  CADENCE_H: 4,
  // Pool fees are 1% to 10% a side, so small reweights are not worth trading.
  MIN_TURNOVER: 0.05,

  // Montra coins launch near 43 HYPE market cap. 10x from hour one and at least
  // 500 HYPE (about $33K) is a coin that clearly ran, not one that wobbled.
  RUNNER_MULT: 10,
  RUNNER_MIN_MCAP_HYPE: 500,

  // Two early holds of runners is the least that is not luck.
  FINDER_MIN_RUNNERS: 2,
  FINDER_EARLY_H: 6,
  // "before the price reached 3 times its hour one price" (spec).
  FINDER_EARLY_MULT: 3,
  // "did not sell more than half of that buy within 24 hours" (spec).
  FINDER_MAX_SOLD_24H: 0.5,

  // Three flips is a habit. One minute is the launch rush. 30 minutes is a flip.
  SNIPER_MIN_COINS: 3,
  SNIPER_WINDOW_S: 60,
  SNIPER_FLIP_MIN: 30,
  // "sold more than 80%" (spec).
  SNIPER_FLIP_FRAC: 0.8,
  SNIPER_RATE: 0.5,

  // Early buyers are wallets that bought in the coin's first 10 minutes (spec).
  BUNDLE_LAUNCH_MIN: 10,
  // Set before any outcome was looked at. A farm tops up its wallets in the hours
  // before a launch; a day covers that prep and keeps old, unrelated transfers out.
  BUNDLE_FUND_WINDOW_H: 24,
  // Two wallets from one sender can be a person and a friend. Three fanned out
  // into the same launch within a day is a plan.
  BUNDLE_MIN_GROUP: 3,
  // Smaller sends are dust or address poisoning, too small to pay for a real buy.
  BUNDLE_MIN_FUND_HYPE: 0.01,
  // A wallet that funded 100 different early buyers is an exchange or service
  // hot wallet, not one farm, so from then on its sends link nobody.
  BUNDLE_HUB_WALLETS: 100,
  // A sender that had already sent 1,000 transactions when it paid the buyer is a
  // service or bot (exchange, bridge solver), not a wallet set up to seed a farm.
  BUNDLE_HUB_NONCE: 1000,

  // Core: three days old, real daily buyers, about $20K market cap.
  CORE_MIN_AGE_D: 3,
  CORE_MIN_BUYERS_DAY: 20,
  CORE_MIN_MCAP_HYPE: 300,
  CORE_SLOTS: 10,
  // A Core coin stays while it ranks within this many, so rank noise does not churn.
  CORE_KEEP_RANK: 14,
  CORE_TOTAL_WEIGHT: 0.6,

  // Rising: never in the first 2 hours, only up to 3 days old.
  RISING_MIN_AGE_H: 2,
  RISING_MAX_AGE_H: 72,
  // 10 Core plus 6 Rising is the 16 coin limit.
  RISING_SLOTS: 6,
  // 25 separate buyers in 6 hours is a crowd, not a few friends.
  G_BUYERS6H: 25,
  // The creator group may have sold at most half of what it bought.
  G_CREATOR_SOLD: 0.5,
  // Top 10 wallets hold at most half of what all wallets hold (pool excluded).
  G_TOP10: 0.5,
  // Bundles bought at most 15% of supply.
  G_BUNDLE: 0.15,
  // Snipers made at most 40% of first hour buy volume.
  G_SNIPER: 0.4,
  // The top 3 wallets made at most 60% of 24 hour volume.
  G_WASH: 0.6,
  // About $10K market cap, so a weight can actually be bought.
  G_MIN_MCAP_HYPE: 150,
  G_MAX_FEE: 0.03,
  G_MIN_FINDERS: 0,
  G_MIN_VOL_LAUNCH: 0,
  G_MAX_PRICE_VS_FIRST: 1e9,

  // One finder counts as much as 20 new holders.
  W_FINDER: 1,
  W_GROWTH: 0.05,
  W_SNIPER: 5,
  W_BUNDLE: 10,

  // Enter small, grow 2 points a good round, cap at 8%.
  PROBATION_W: 0.02,
  GROW_STEP: 0.02,
  RISING_CAP: 0.08,
  // No single coin above 15% after prices move.
  ANY_CAP: 0.15,

  // Three finders selling in 6 hours is the smart money leaving.
  DROP_FINDER_SELLERS: 3,
  // Below 8 buyers in 6 hours the crowd is gone.
  DROP_MIN_BUYERS6H: 8,
  // Half off its peak since entry.
  DROP_DRAWDOWN: 0.5,
  // Creator group sold more than a quarter of what it held at entry.
  DROP_CREATOR_SOLD: 0.25,
  DROP_MIN_MCAP_HYPE: 150,

  MAX_COINS: 16,

  // Thin pools: 1% on top of the pool fee on every traded delta.
  SLIPPAGE_BPS: 100,
};

export function withParams(over: Partial<Params> = {}): Params {
  return { ...DEFAULTS, ...over };
}
