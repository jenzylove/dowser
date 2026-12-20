# Preregistration: busy but flat at one hour

Written 20 Dec 2026, before any of the runs below.

## Why

The earlier replays used a cache of about 4,300 coins that were all among the most held or graduated.
That is a winners-only sample of 238,180 launches, so those results are biased.

`replay/scan_launches.py` now lists every launch from the PoolManager Initialize logs (launch hook only)
and pulls every one. Week one (10 to 17 Nov 2026): 44,867 launches, 44,104 pulled, 763 never traded.

The first-hour diagnostic on that week (`replay/src/diag-early.ts`, `results/diag-early-all.json`):

- 40,300 launches (91%) had no buyer at all in the first 30 minutes.
- 57 ran 10x over their hour-one price with a market cap of at least 500 HYPE.
- At 60 minutes, "at least 300 HYPE traded and price within 1.2x of the first trade" picked 76 coins, and 39 of them ran.
- It held in both halves of the week (18 of 35 and 21 of 41).

Those thresholds were read from this week, so week one is the tuning week.
The final test is on a week the rule has never seen.

## Data

- **Tune:** `CACHE_DIR=cache-all`, `--split full --start 2026-11-10T00:00:00Z --end 2026-11-20T00:00:00Z`.
  Launches stop on 17 Nov; the extra three days let held coins play out.
- **Test:** `CACHE_DIR=cache-wk2` (every launch from 24 Nov to 1 Dec 2026, scanned the same way),
  `--split full --start 2026-11-24T00:00:00Z --end 2026-12-04T00:00:00Z`. Run once, at the end.

There is no Core layer here, because neither scan holds the older coins (CORE_SLOTS 0).

## Base setting (S)

{"CADENCE_H":1,"RISING_MIN_AGE_H":1,"RISING_MAX_AGE_H":2,"G_BUYERS6H":0,"G_MIN_MCAP_HYPE":0,"G_TOP10":1,"G_WASH":1,"G_CREATOR_SOLD":1,"G_SNIPER":1,"G_BUNDLE":1,"G_MIN_VOL_LAUNCH":300,"G_MAX_PRICE_VS_FIRST":1.2,"DROP_DRAWDOWN":1,"DROP_MIN_BUYERS6H":3,"DROP_MIN_MCAP_HYPE":0,"CORE_SLOTS":0,"RISING_SLOTS":12}

The fee and copycat gates stay on.

The comparison is **blind**: S with G_MIN_VOL_LAUNCH 0 and G_MAX_PRICE_VS_FIRST 1e9 (any coin that traded).

## One change at a time, in this order

Each step starts from the best setting so far and tries the listed values:

1. G_MIN_VOL_LAUNCH: 200, 500
2. Check time: RISING_MIN_AGE_H/RISING_MAX_AGE_H 0.5/1.5
3. RISING_SLOTS: 6, 24
4. Size per coin: PROBATION_W 0.05, 0.08 (RISING_CAP raised to match where needed)
5. Exit: DROP_DRAWDOWN 0.5 (sell when 50% under its peak since entry)

A change is kept only if the final multiple rises and the max drawdown is no more than 10 points worse.

## Reported

Every run is appended to `replay/runs.jsonl`.

The final setting runs once on the test week next to blind, random launches, and top by market cap.
The test result is published whatever it shows.
