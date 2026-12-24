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

## Addendum four result (run Dec 24 2026)

Command: `python -I replay/fast/crowd.py`. Full output in `replay/fast/crowd-log.txt` and `crowd-log.json`.
Week four was re-pulled with a 30 swap floor first: 33 more coins, 135 in all. The live row (50 buyers, cap
1.5) reproduces the fast keeper numbers above in every week (1.058, 1.032, 1.049, 0.983).

Fast keeper mean per trade, trades in brackets. The live rule is the bottom row of the first block.

| Price cap 1.5x | Week one | Week two | Week three | Week four |
|---|---|---|---|---|
| 30 buyers | 1.099x (140) | 0.988x (308) | 0.997x (273) | 0.944x (9) |
| 40 buyers | 1.059x (105) | 1.016x (186) | 1.017x (152) | 0.983x (6) |
| **50 buyers, live** | **1.058x (79)** | **1.032x (110)** | **1.049x (88)** | **0.983x (5)** |

| Price cap 2x | Week one | Week two | Week three | Week four |
|---|---|---|---|---|
| 30 buyers | 1.007x (190) | 0.977x (417) | 0.941x (427) | 0.834x (16) |
| 40 buyers | 1.014x (126) | 0.998x (230) | 0.994x (222) | 0.857x (10) |
| 50 buyers | 1.030x (86) | 1.007x (129) | 1.053x (117) | 0.912x (6) |

| Price cap 3x | Week one | Week two | Week three | Week four |
|---|---|---|---|---|
| 30 buyers | 0.958x (274) | 0.940x (725) | 0.912x (720) | 0.814x (21) |
| 40 buyers | 0.976x (171) | 0.975x (416) | 0.948x (396) | 0.843x (12) |
| 50 buyers | 1.015x (111) | 1.019x (233) | 0.940x (220) | 0.867x (7) |

**Verdict: the live rule stays.** No setting meets the four conditions.

- 30 buyers trades two to three times as often and loses money in weeks two, three and four.
- 40 buyers stays above 1.0x in the busy weeks but gives up 0.032 in week three, and adds one trade in week four.
- A wider price cap brings more trades and a lower mean in every week but one, and is clearly worse in week four.

More trades are there to be had, and they are the losing ones. The crowd bar and the price cap are what the edge is made of.

**Dead launches.** Under the live rule 5, 17, 28 and 1 launches passed the bar in weeks one to four and never
traded again, so the model could not fill them and the means above leave them out. Booked at 0.98x each
(fees paid, nothing gained), the live rule's means are 1.053x, 1.025x, 1.032x and 0.983x.

**The six live checks, Dec 22 to 24.** Only one launch had 30 to 49 buyers at the check, and it was already at
2.38x. A 30 buyer bar would have added no live trade.

## Addendum five result (run Dec 24 2026)

Command: `python -I replay/fast/crosscheck.py --env <file with the key>`. Full output in `replay/fast/crosscheck-log.json`.

| Week | Trades | Entry inside CoinGecko's candle | Outside | No candle | Dead launches | Confirmed dead |
|---|---|---|---|---|---|---|
| one | 79 | 74 | 5 | 0 | 5 | 5 |
| two | 110 | 99 | 10 | 1 | 17 | 17 |
| three | 88 | 80 | 8 | 0 | 28 | 28 |
| four | 5 | 4 | 1 | 0 | 1 | 1 |
| **all** | **282** | **257** | **24** | **1** | **51** | **51** |

- 257 of 282 entry prices sit inside CoinGecko's own one minute candle. 23 of the 24 outside are off by 1% to
  6%, 21 of them on the cheap side. One (`0xa5ad…7446`) is a pool CoinGecko quotes the other way round; turned
  over, it matches.
- If every cheap side miss were moved up to the candle low, the mean over all 282 trades would drop by about
  0.002x. The headline numbers do not depend on them.
- All 51 launches that Montra's data shows dying after the check are dead on CoinGecko too. The replay dropped
  no real trade.

**Rerun, same day.** The first run counted the flipped pool as a miss, so the script was changed to try a
candle both ways round and run again (`replay/fast/crosscheck-log.txt`). Result: 282 trades, 259 inside,
23 outside (21 on the cheap side, the widest by 5.9%), none without a candle; the one trade
that had no candle in the first run now has one and matches. Dead launches unchanged, 51 of 51. For the three
weeks the site and the README show: 277 trades, 255 inside, 50 of 50 dead launches confirmed.

## Addendum six, written Dec 24 2026 before it is run: what happens above the price cap

The owner asks whether the 1.5x price cap is too low, because the launches the live keeper refused on price
(2.15x, 2.38x) kept rising after the check.

**What runs.** `python -I replay/fast/bands.py`, fast keeper fill, exits untouched, dead launches booked at 0.98x.

1. **Bands.** Every launch with 50 or more buyers at the check, split by its price at the check: up to 1.5x,
   1.5x to 2x, 2x to 3x, 3x to 5x, above 5x. Per band and week: trades, mean, share that won, share that reached
   2x from the buy, and the highest point reached in six hours. The same split for 80 or more buyers, to see
   whether a bigger crowd makes a higher price safe.
2. **The six live checks.** Each launch the live keeper checked since Dec 22 is pulled in full from Montra's API
   and run through the same exit rule from the check onward, whether it passed or not.

This is a description of data already seen, not a test. Any change to the live rule still has to meet the four
conditions of addendum four; a rule that buys a band above 1.5x only for big crowds counts as a setting and is
scored the same way. The table is published either way.

## Addendum seven, written Dec 24 2026 before it is run: crowds that have already left

Addendum four found launches that pass the bar and never trade again: 5, 17 and 28 in weeks one to three.
The keeper would buy each of them and get its money back less fees. The owner asks why the bot buys them at all.

**Idea.** A crowd that is real is still buying when the check comes. A crowd that is fifty wallets in one burst
is not. So add one condition to the entry: at least one buy in the last W seconds before the check.

**What runs.** `python -I replay/fast/fakecrowd.py`: the live rule, fast keeper fill, dead launches booked at
0.98x, with the condition at W = 15, 30 and 60 seconds, on weeks one to four.

**Decision rule, fixed now.** The condition is adopted at the widest W for which all hold:

1. it refuses at least 80% of the dead launches in weeks one to three taken together,
2. it keeps at least 90% of the trades that did fill, in each of weeks one, two and three,
3. the mean is higher than the live rule's in each of weeks one, two and three, and not lower in week four.

The widest W is preferred because Montra's API can run some seconds behind at the check. If no W meets all
three, nothing changes. This is tuning on weeks already seen: the sealed week three figure stays the figure for
the rule as it was locked, and any figure with the new condition is labelled as a later refinement.

## Addendum six result (run Dec 24 2026)

Commands: `python -I replay/fast/bands.py` and `python -I replay/fast/bands.py --live`. Full output in
`replay/fast/bands-log.txt`, `bands-log.json`, `live-checks-log.txt` and `live-checks-log.json`.

**Bands, weeks one to three together, 50 or more buyers at the check.**

| Price at the check | Trades | Mean | Median | Won | Reached 2x after the buy | Typical peak |
|---|---|---|---|---|---|---|
| **up to 1.5x (live rule)** | 327 | **1.035x** | 0.979x | 11% | 18% | 1.00x |
| 1.5x to 2x | 55 | 0.951x | 0.656x | 18% | 20% | 1.14x |
| 2x to 3x | 233 | 0.928x | 0.674x | 28% | 23% | 1.33x |
| 3x to 5x | 316 | 0.922x | 0.762x | 28% | 25% | 1.40x |
| above 5x | 234 | 0.887x | 0.746x | 26% | 30% | 1.42x |

Launches above the cap do keep rising for a while: more of them win, and the typical one peaks 30% to 40%
above the buy. But the ones that fall, fall hard (the median trade loses a quarter to a third), and the average
is a loss in every band above 1.5x. The same holds with 80 or more buyers. Week four agrees on its few trades.

Adding a band only for very big crowds (120 or more buyers, up to 5x) reads 1.054x, 1.058x, 1.035x, 0.983x: no
worse than the live rule, but it adds 1, 6 and 9 trades in the busy weeks and none in week four, so it fails the
fourth condition of addendum four. **The cap stays at 1.5x.**

**The six live checks, replayed on their real trades.**

| Launch | Buyers | Price at the check | Rule | Exit rule from the check | Peak after the buy |
|---|---|---|---|---|---|
| AECO | 88 | 1.14x | passed | 0.83x | 1.14x at 21 min |
| TIDE | 195 | 26.06x | refused | 0.82x | 2.24x at 190 min |
| ELYDEX | 18 | 1.30x | refused | 0.74x | 1.07x at 7 min |
| PAIR | 86 | 6.17x | refused | 1.18x | 1.98x at 14 min |
| QUEB | 58 | 4.03x | refused | 0.66x | 1.03x at 3 min |
| SPHINCS | 42 | 2.56x | refused | 1.31x | 1.92x at 8 min |

Of the four refused on price or crowd above the cap, two would have been small wins and two were losses, which
is what the band table says to expect.

**A keeper bug found by this run.** The replay's price at the check did not match what the live keeper had
logged (QUEB: 4.03x here, 1.45x live, and a pass). Montra's API returns trades newest first and several can
share one second; the keeper sorted by time only, so in a launch sniped in its launch second the "first trade"
was the last trade of that second. The keeper and the site's check now order trades by time and then Montra's
id, the order the replay has always used, with a test built from the QUEB case. On the fixed code all six
launches give the same buyers and price as the replay. The keeper was not live when QUEB was checked; no money
was put at risk by it.

## Addendum seven result (run Dec 24 2026)

Command: `python -I replay/fast/fakecrowd.py`. Full output in `replay/fast/fakecrowd-log.txt` and `fakecrowd-log.json`.

| | Week one | Week two | Week three | Week four |
|---|---|---|---|---|
| live rule | 1.053x (84), 5 dead | 1.025x (127), 17 dead | 1.032x (116), 28 dead | 0.983x (6), 1 dead |
| buy in the last 15 s | 1.100x (59), 0 dead | 1.022x (66), 0 dead | 1.154x (38), 1 dead | 0.989x (2), 0 dead |
| buy in the last 30 s | 1.074x (69), 0 dead | 1.063x (75), 0 dead | 1.107x (49), 3 dead | 0.989x (2), 0 dead |
| buy in the last 60 s | 1.062x (77), 2 dead | 1.040x (99), 5 dead | 1.058x (78), 10 dead | 0.986x (3), 0 dead |

**Verdict: not adopted.** The condition does refuse dead launches (47 of 50 at 30 seconds) and the mean is
higher in every week, but it fails the second condition at every W: at 30 seconds it also refuses 13%, 32% and
48% of the trades that did fill. It is a general tightening, not a fake crowd filter, and it would cut the
number of trades by up to half. The live rule is unchanged. Dead launches cost the fees on one slot each and
stay counted in the published means.
