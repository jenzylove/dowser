# Preregistration: tuning the fast entry rule

Written 20 Dec 2026, before any of the runs below. Follows PREREG-fast-entry.md (week two: 1.054x, thin).

## Data

- **Tune:** week one (`replay/cache-all`, 10 to 17 Nov) and week two (`replay/cache-wk2`, 24 Nov to 1 Dec).
- **Test:** week three (`replay/cache-wk3`, 1 to 8 Dec), pulled the same way (coins with fewer than 50 swaps
  skipped, since no setting below can pass them). It is not opened until the final run.

## Scoring

Every setting is scored with the realistic fill: entry at the first trade at least 30 seconds after the check,
1% fee each way. Exits fill at the trade that crosses them.

**Score = the lower of the two week means**, so a setting must work in both weeks, not just in one.
A setting needs at least 100 trades over the two weeks.

## One lever at a time, in this order

Each stage starts from the best setting so far. A change is kept only if it raises the score by at least 0.01.

1. **Exit:** take profit {2, 3, 5, none} x stop {0.5, 0.7, 0.8} x trailing stop {none, 30%, 50% under the peak since entry}
   x longest hold {1, 6, 24 hours}.
2. **Check time:** 1, 1.5 or 2 minutes after launch.
3. **Crowd:** at least {50, 80, 120} different buyers, price at most {1.5, 2, 3}x the first trade.
4. **Who bought:** the top 5 buyers' share of buy volume up to the check, at most {no limit, 50%, 35%}.

Start: check 2 min, 50 buyers, 2x, take profit 3x, stop 0.7x, no trail, 24 hours (the frozen rule).

## Test

The final setting runs once on week three, next to the frozen rule.

**Pass:** the tuned setting's realistic mean on week three is above 1.0x.

Both results are published whatever they show. Every stage's full table goes to `replay/fast/tune-log.txt`.
