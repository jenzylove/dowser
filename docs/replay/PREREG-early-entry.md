# Preregistration: early entry, drop only the dead

Written and committed 20 Dec 2026 before any run below.

## Why

The first full train run (train-20261220T011142) lost: Dowser 0.48x, top by market cap 0.61x, one random
launch per window held to the end 1.97x. Montra coins fall back toward their launch price rather than to
zero, so a late entry that sells into a drop buys high and sells low.

## What changes in the replay

- Buys in a coin's first 30 minutes pay Montra's anti-snipe fee, modeled as a straight line from 99% at
  launch down to the pool fee at 30 minutes (the real curve is not published). Every strategy pays it.
- Members have their own death floor, DROP_MIN_MCAP_HYPE, separate from the entry floor.

## The grid (train half only, 96 runs)

| Param | Values |
|---|---|
| RISING_MIN_AGE_H | 0.5, 1, 2 |
| DROP_DRAWDOWN | 0.7, 1.0 (1.0 means never drop for a drawdown) |
| DROP_MIN_BUYERS6H | 3, 8 |
| DROP_MIN_MCAP_HYPE | 60, 150 |
| Core | CORE_SLOTS 0; or CORE_SLOTS 4 with CORE_TOTAL_WEIGHT 0.3 |
| Rising | RISING_SLOTS 6; or RISING_SLOTS 12 |

Everything else stays at the committed defaults.

## How the winner is picked

1. Only runs with a train max drawdown of 60% or less.
2. Highest train final multiple.
3. Runs within 0.05 of the best count as tied; the tie goes to the fewest adds.

The winner then runs once on the test half. The result is published whatever it shows, next to both
baselines. If no run passes step 1, nothing is picked and that is reported.

Every grid run is appended to replay/runs.jsonl.
