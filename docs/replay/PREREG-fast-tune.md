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

## Tuning result (weeks one and two)

Full tables in `replay/fast/tune-log.txt`.

| Stage | Result | Score (lower week) |
|---|---|---|
| start (frozen rule) | | 1.054 |
| exit | **kept**: take profit 5x, stop 0.5x, trailing stop 30% under the peak since entry, hold 6 hours | 1.256 |
| check time | no change (1 min: too few trades; 1.5 min: 1.136) | 1.256 |
| crowd | **kept**: price at most 1.5x the first trade | 1.310 |
| who bought | no change (top 5 limits cut trades and returns) | 1.310 |

Final: check 2 min, 50 buyers, price at most 1.5x first, take profit 5x, stop 0.5x, trailing 30%, hold 6 hours.

## Addendum, written before week three is opened: keeper execution

The vault may only swap within a set range of a recorded average price. A 2 minute old coin has no long record,
so the keeper records the price 3 times in the 30 seconds before each trade and then swaps.
Every exit therefore lands about 30 seconds after it triggers, just as entries already do.

The **executed** score models this:

- An exit fills at the first trade at least 30 seconds after the trigger.
- A sell is refused while the price is under 80% of the average of the trades in the 30 seconds before it
  (the 20% limit). It retries at each later trade.
- Fees as before.

On week three both the tuned rule and the frozen rule are reported, each with the plain fill and the executed fill.

**The pass rule is unchanged:** the tuned rule's plain realistic mean is above 1.0x. The executed number is
reported next to it as the number the live keeper should expect.

## Addendum two, before week three: how fast the keeper must be

Measured on weeks one and two only (already seen). Tuned rule, mean per trade after fees:

| Buy wait | Exit wait | 20% price check | Week one | Week two |
|---|---|---|---|---|
| 30 s | 0 s (trigger trade itself, not reachable) | off | 1.324 | 1.307 |
| 30 s | 3 s | off | 1.094 | 1.087 |
| 30 s | 3 s | on | 1.033 | 1.024 |
| 30 s | 10 s | off | 1.056 | 1.051 |
| 30 s | 30 s | on | 1.015 | 1.016 |
| 10 s | 3 s | off | 1.114 | 1.097 |
| 10 s | 3 s | on | 1.058 | 1.032 |
| 3 s | 3 s | on | 0.987 | 0.989 |

Most of the plain fill edge comes from selling on the trade that triggers the exit, which no keeper can do.
With a few seconds of reaction time, about 3% to 10% per trade remains, and the price check costs a few points.

Week three also reports **fast keeper**: buy wait 10 s, exit wait 3 s, price check on. That is the number the
live keeper should expect if it reacts within seconds.

## Week three result (run once, Dec 22 2026)

Week three: 64,684 launches from Dec 1 to Dec 8, 2,279 with 50 or more swaps pulled in full, 62,395 thin, 10 not launches.
The fast keeper fill was added to the report before the run and checked against weeks one and two first: it
reproduces 1.058 and 1.032 from the table above (price check window 30 s). Command: `python -I replay/fast/tune.py --test`.

| Rule | Trades | Mean | Median | Wins | 90% range | Chance under 1.0 |
|---|---|---|---|---|---|---|
| tuned, plain fill | 86 | **1.097x** | 0.980x | 19% | 1.004 to 1.209 | 4% |
| tuned, executed (30 s waits) | 86 | 1.009x | 0.980x | 12% | 0.920 to 1.108 | 47% |
| frozen, plain fill | 115 | 1.017x | 0.974x | 9% | 0.925 to 1.113 | 41% |
| frozen, executed | 115 | 0.977x | 0.974x | 10% | 0.872 to 1.084 | 66% |
| **fast keeper** (10 s buy, 3 s exit, check on) | 88 | **1.049x** | 0.980x | 14% | 0.938 to 1.178 | 27% |

**Verdict: pass.** The preregistered rule was a tuned plain mean above 1.0x on week three; it is 1.097x.
Tuning beat the frozen rule on fresh data in every fill. A keeper that reacts within seconds keeps about +5%
per trade; one that waits 30 s keeps about +1%, which is noise. The edge comes from a few runners: the median
trade loses about 2%.

## Addendum three, written Dec 23 2026 before any week four data is pulled: the quiet market

Montra now lists about 720 launches a day, against 6,000 to 9,000 a day in the three weeks above.
The live keeper watched for 36 hours and saw 4 launches reach the screen and 1 pass.

Week four is every launch from Dec 15 to Dec 22 2026, scanned the same way into `replay/cache-wk4`
(coins with fewer than 50 swaps skipped). The tuned rule in `replay/fast/best.json` runs on it once,
unchanged, with the same five fills. Command: `python -I replay/fast/tune.py --week cache-wk4`.

Two questions, both answered whatever the numbers are:

1. How many trades does the rule make in a week of this market?
2. Is the fast keeper mean still above 1.0x?

Nothing is tuned on week four. With few trades the range will be wide, and it is reported as it is.

## Week four result (run once, Dec 23 2026)

Week four: 6,833 launches from Dec 15 to Dec 22, about a tenth of week three. 102 had 50 or more swaps and were pulled in full, 6,716 were thin, 15 were not launches.

| Rule | Trades | Mean | Median | Wins | 90% range | Chance under 1.0 |
|---|---|---|---|---|---|---|
| tuned, plain fill | 5 | 0.969x | 0.980x | 0% | 0.950 to 0.980 | 100% |
| tuned, executed (30 s waits) | 5 | 0.983x | 0.980x | 20% | 0.976 to 0.995 | 99% |
| frozen, plain fill | 6 | 0.915x | 0.978x | 0% | 0.811 to 0.979 | 100% |
| frozen, executed | 6 | 0.913x | 0.978x | 17% | 0.775 to 0.988 | 100% |
| **fast keeper** | 5 | **0.983x** | 0.980x | 20% | 0.975 to 0.995 | 99% |

**Answers.**

1. The rule made 5 trades in the whole week. In the three earlier weeks it made 77 to 110.
2. No. The fast keeper mean is 0.983x. The five trades went nowhere and paid their fees, about 2% each.

With one slot in five per trade, that week costs the vault about 2% in total. The rule stays out when there is no crowd, which is what it is built to do, but in a quiet market it has nothing to win either. Five trades is too few to say more than that.

## Addendum four, written Dec 24 2026 before anything below is run: a lower crowd bar

The live keeper has run for six hours and bought nothing. Six launches reached the screen since Dec 22.
Four were refused on price (2.15x, 2.38x, 26x) or crowd (18 buyers), two passed before the keeper went live.
The owner asks whether a 30 buyer bar would give more trades.

The crowd stage above only tried 50, 80 and 120 buyers. A bar under 50 has never been run.

**What runs.** `python -I replay/fast/crowd.py`: the tuned rule with only the crowd bar changed, buyers in
{30, 40, 50} and price cap in {1.5, 2, 3}, exits untouched, on weeks one, two, three and four, with the fast
keeper fill (10 s buy, 3 s exit, price check on). The loader keeps coins with 30 or more trades instead of 50.

**Known gap, stated before the run.** Weeks two, three and four were pulled skipping coins with fewer than 50
swaps. A coin with 30 to 49 swaps in its whole life can pass a 30 or 40 buyer bar and is almost surely dead
after, so its absence flatters the lower bars in those weeks. Week one holds every coin and is the clean read.
Week four is re-pulled with a 30 swap floor before its row is read. The script also counts launches that pass
a bar and never trade again; those are reported, and a second mean counts each of them as a 0.98x trade (fees
paid, nothing gained).

**This is tuning, not a test.** Weeks three and four were run once as tests and are being opened again here.
After this there is no unseen week. The live keeper is the only forward test left.

**Decision rule, fixed now.** A setting replaces the live one only if, on the fast keeper fill, all hold:

1. its mean is above 1.0x in each of weeks one, two and three,
2. its mean is not more than 0.02 under the live setting's in any of those weeks,
3. its mean in week four is not under the live setting's,
4. it makes at least one and a half times the live setting's trades in week four.

If no setting meets all four, the live rule stays as it is. The table is published either way.

## Addendum five, written Dec 24 2026 before it is run: a second source for the prices

Every number above comes from one source, Montra's own trade API. CoinGecko indexes the same launch pools on
Elysium on its own, from the chain. `python -I replay/fast/crosscheck.py` asks it two things, for every trade
the tuned rule made on the fast keeper fill in weeks one to four:

1. **Entry price.** Does the replay's entry price sit inside CoinGecko's one minute candle for that minute
   (low to high, 1% slack)? Reported as matched, outside, or no candle.
2. **Dead launches.** For each launch that passed the bar and that Montra's API shows never trading again,
   does CoinGecko show any trade in the six hours after? If it does, the replay dropped a real trade.

Nothing is tuned from this. The counts are published as they come, mismatches listed by address.
