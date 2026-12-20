# Preregistration: fast entry on real buyers

Written 20 Dec 2026, before week two (24 Nov to 1 Dec 2026) is looked at.

## What changed

Two errors were found in the earlier work. Both were fixed or measured before this rule was written.

1. **Runner label.** It counted a pump and dump inside the first hour as a runner. Fixed in bc0015e.
   With the fix, only 9 of 44,104 week one launches rose 10x after hour one.
2. **Launch fee.** The replay charged a launch fee of up to 99% for 30 minutes. In real trades on 600 busy coins,
   buyers paid about 1% over the pool price at every age, from the first 10 seconds on.

The week one forward test showed that every entry at 30 or 60 minutes loses before fees, and that the edge is
in the first minutes.

## The rule (frozen, `replay/fast/fast_rule.py`)

- Look at a launch **2 minutes** after it starts.
- Enter only if at least **50 different wallets have bought** and the price is at most **2x the first trade**.
- Sell at **3x** entry, or at **0.7x** entry, or at the last trade inside 24 hours.

## Fills

- **tuned:** entry at the last trade price at the check.
- **realistic:** entry at the first trade at least 30 seconds after the check, with 1% fee each way.

The stop is filled at the trade that crosses it, so a gap below 0.7x is counted at its real price.

## Week one (tuning, already seen)

| Check | Fill | Trades | Mean | Median | Wins | Hit 3x |
|---|---|---|---|---|---|---|
| 2 min | tuned | 91 | 1.184x | 0.917x | 18% | 16 |
| 2 min | realistic | 84 | 1.198x | 0.944x | 19% | 16 |
| 5 min | tuned | 175 | 1.096x | 0.996x | 10% | 15 |
| 5 min | realistic | 151 | 1.090x | 0.979x | 9% | 14 |

## The test

Run once on `replay/cache-wk2` with check 2 (primary) and check 5 (secondary).

**Pass:** the realistic mean at 2 minutes is above 1.0x.

The result is published whatever it shows. No setting changes after this file is committed.

## Result on week two (run once, 20 Dec 2026)

34,803 launches. 1,925 pulled in full; 32,868 had fewer than 50 swaps in their whole life, so they could never pass.

| Check | Fill | Trades | Mean | Median | Wins | Hit 3x |
|---|---|---|---|---|---|---|
| 2 min | tuned | 146 | 1.021x | 0.889x | 10% | 13 |
| 2 min | realistic | 129 | **1.054x** | 0.904x | 12% | 15 |
| 5 min | tuned | 343 | 0.991x | 0.968x | 7% | 22 |
| 5 min | realistic | 300 | 0.990x | 0.952x | 8% | 23 |

**Pass, by the rule above:** the realistic mean at 2 minutes is above 1.0x.

How sure (5,000 bootstrap resamples of the realistic trades):

- Week one: 90% range 1.049x to 1.355x; 1% chance the true mean is under 1.0x.
- Week two: 90% range 0.958x to 1.158x; **20% chance the true mean is under 1.0x**.

The edge shrank from about +20% to about +5% on unseen data. It is real enough to pass, but thin.
The 5 minute check breaks even at best, so speed matters.
