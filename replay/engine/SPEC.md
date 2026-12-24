# Wallet scoring model (research)

This folder holds the wallet scoring model used by the first replays in [docs/replay](../../docs/replay). The rule that runs live is the two minute check in [keeper/src/rule.ts](../../keeper/src/rule.ts).

The model is pure code with no network calls. Everything below describes how the replays in `replay/src` use it.

## Golden rule: no lookahead

Every decision made at time T uses only data with a timestamp at or before T. That covers the trades, the candles and the wallet classes. Current holder snapshots must never be used in the replay. Holdings at T are rebuilt from trades.

## Inputs

For each coin (from `replay/cache/<address>.json.gz`, written by `replay/pull.py`):

- `meta`: address, symbol, name, creator, launchedAt, supply, quote, totalFeePips and the rest of `/api/tokens`
- `trades`: id, block, logIndex, t (ms), trader (the buyer or seller wallet; on the creator's first trade `trader` is the pool manager and `sender` is the creator), isBuy, quoteAmount (wei of the quote, usually HYPE), tokenAmount, hookFee, price
- `candles`: hourly, t, open, high, low, close (quote per token), volumeQuote, trades. Hours with no trades have no candle.

Prices are in the coin's quote. Most coins are quoted in HYPE. The replay only uses HYPE-quoted coins and measures everything in HYPE.

## Wallet classes (global, rebuilt as of T)

- **Runner (a coin):** by time T its price reached at least `RUNNER_MULT` times its price one hour after launch, and its market cap reached at least `RUNNER_MIN_MCAP_HYPE`.

- **Finder (a wallet):** in at least `FINDER_MIN_RUNNERS` different runners, it bought within the first `FINDER_EARLY_H` hours, before the price reached 3 times its hour-one price, and did not sell more than half of that buy within 24 hours.

- **Sniper (a wallet):** in at least `SNIPER_MIN_COINS` coins, it bought in the first `SNIPER_WINDOW_S` seconds and sold more than 80% within `SNIPER_FLIP_MIN` minutes. That has to describe at least `SNIPER_RATE` of its early buys.

- **Bundle (a group of wallets):** among one coin's early buyers (wallets that bought in its first `BUNDLE_LAUNCH_MIN` minutes, creator left out), the wallets that received at least `BUNDLE_MIN_FUND_HYPE` HYPE, or any amount of the coin itself, from the same plain wallet in the `BUNDLE_FUND_WINDOW_H` hours before their buy. A funder that also bought early belongs to its own group. A group of at least `BUNDLE_MIN_GROUP` wallets is a bundle, known once its last needed member has bought. Money from contracts (routers, the pool manager, bridges) never links wallets, and neither does a sender that had already sent `BUNDLE_HUB_NONCE` transactions when it paid (an exchange or bridge solver wallet). A funder also stops linking anyone once it has funded `BUNDLE_HUB_WALLETS` different early buyers across all coins (an exchange or service hot wallet). Transfers come from `replay/cache/_funding.json.gz`, written by `replay/funding.py`; a transfer always lands before the buy it explains, so nothing looks ahead.

- **Creator linked:** the creator, plus any wallet that bought in the creator's first transaction block, plus any early buyer that the creator or one of those wallets funded inside the same window (known from that buyer's buy).

## Coin features at T

- `ageH`
- `buyers6h`, `buyers24h`: distinct buying wallets
- `holdersAtT`: rebuilt from trades, wallets with a positive balance
- `holderGrowth24h`
- `creatorSoldFrac`: share of the creator's bought tokens that were sold
- `top10Share`: rebuilt share held by the top 10 wallets, excluding the pool
- `finderBuyers`: count of finders who bought and still hold
- `finderSellers6h`: finders who sold more than half in the last 6 hours
- `sniperEarlyShare`: share of first-hour buy volume from snipers
- `bundleShare`: share of supply bought by bundle wallets
- `washShare`: share of 24-hour volume from the top 3 wallets
- `cloneOf`: the symbol matches a bigger, older coin
- `mcapHype`, `vol24hHype`, `drawdownFromPeak`, `changeSinceEntry`

## Selection

**Core:** age at least `CORE_MIN_AGE_D` days, at least `CORE_MIN_BUYERS_DAY` distinct buyers on each of the last 3 days, and `mcapHype` at least `CORE_MIN_MCAP_HYPE`. Rank by `vol24hHype`, keep the top `CORE_SLOTS`.

**Rising:** age between `RISING_MIN_AGE_H` and `RISING_MAX_AGE_H`. It must pass every gate:

- `buyers6h` at least `G_BUYERS6H`
- `creatorSoldFrac` at most `G_CREATOR_SOLD`
- `top10Share` at most `G_TOP10`
- `bundleShare` at most `G_BUNDLE`
- `sniperEarlyShare` at most `G_SNIPER`
- `washShare` at most `G_WASH`
- not a clone
- `mcapHype` at least `G_MIN_MCAP_HYPE`

Score is `W_FINDER * finderBuyers + W_GROWTH * holderGrowth24h - W_SNIPER * sniperEarlyShare - W_BUNDLE * bundleShare`. Keep the top `RISING_SLOTS`.

The total is at most 16 coins.

## Weights

- **Core:** proportional to the square root of `mcapHype`, scaled to `CORE_TOTAL_WEIGHT`.

- **Rising:**
  - A new entry gets `PROBATION_W`.
  - Each round its evidence holds (buyers still arriving, no finder selling, no gate failing), it gains `GROW_STEP`, up to `RISING_CAP`.
  - A Rising coin that meets the Core rules graduates to Core.

- **Trim:** any coin above `ANY_CAP` after prices move is trimmed back to the cap.

- **Drop** as soon as any of these is true:
  - a gate fails
  - `finderSellers6h` is at least `DROP_FINDER_SELLERS`
  - `buyers6h` falls under `DROP_MIN_BUYERS6H`
  - `drawdownFromPeak` is at least `DROP_DRAWDOWN`
  - the creator sold more than `DROP_CREATOR_SOLD` since entry

Weights are normalised to 1. Any leftover weight goes to WHYPE.

## Rounds

The engine runs every `CADENCE_H` hours. It emits a new recipe only if the turnover (half the sum of absolute weight changes) is at least `MIN_TURNOVER`. Each recipe line carries a plain sentence saying why the coin is in or out. For example: "In: 14 finders still hold, 212 new buyers in 6 hours." Or: "Out: 4 finders sold in the last 6 hours."

## Replay

- The replay steps through history at `CADENCE_H` and builds the basket value path in HYPE from hourly candle closes.

- **Costs:** each round charges every traded delta its coin's fee tier on both sides, plus `SLIPPAGE_BPS`.

- **Baselines,** measured over the same period:
  - **Top by market cap:** hold the top N coins by `mcapHype` at T, same cadence, same costs.
  - **Random launches:** equal HYPE into coins launched in each window, chosen at random with a fixed seed, held to the end. Averaged over 200 seeds.

- **Split:** parameters are tuned on the first half of the period. The second half is reported untouched. Every run is logged to `replay/runs.jsonl` with its parameters, period, results and git commit. No run is ever deleted.

- **Outputs:** `replay/results/<runId>.json` with the value paths, every round's recipe with reasons, every drop and every add, and the misses: runners never added, and coins added that died.

## Parameters

Every name above is defined in `replay/engine/src/params.ts` with a default. Defaults are written before the first replay run and recorded in `replay/runs.jsonl` as the preregistered run.
