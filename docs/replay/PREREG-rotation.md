# Rotation between Montra's composites: plan, written before the run

Date: 24 Dec 2026. Written and committed before any result was computed.

## Question

Between launches, part of the vault rests in a Montra composite. Should it sit in Bedrock, or move between Montra's own composites by a fixed rule?

## Which composites

Only composites with a pool deep enough for the vault to buy and sell. On 24 Dec 2026 Montra's API lists 51 composites. Four have real depth, all four made by Montra: Bedrock, Elon, Megacap and Compute (each 36 to 125 HYPE in its pool, 8 to 25 HYPE of depth). Every other composite has under 2 HYPE in its pool. A composite is also skipped when its pool depth falls under 5 HYPE or its pool trades more than 1.5% above what its basket holds.

## The rule (primary, fixed now)

Every 6 hours, look at each of the four composites' pool price in HYPE against 24 hours before.

- Hold the one that rose most, or fell least.
- Move only if that one beats the one held by at least 2 percentage points. Otherwise stay.

Cost per move: 0.3% pool fee out, 0.3% pool fee in, plus 0.2% for price impact. 0.8% in all.

## Data and window

Montra's hourly candles for each composite's pool, close prices, carried forward through hours with no trade.
Window: 7 Dec 2026 00:00 UTC (after the launch weekend) to the last full hour on 24 Dec 2026. The rule starts in Bedrock.

## Pass mark

The rule passes if, after costs, it ends above holding Bedrock over the whole window, and also over the second half on its own.
It is compared with two more ways to rest: holding each composite on its own, and holding all four in equal parts.

## Also reported, not used to pick

The same rule with a 12 and 48 hour look back, and with a 1 and 4 point margin. These only show how sensitive the result is. They are not used to pick a rule. If the primary rule fails, it does not ship as written, and the table is published either way.

## Result of the primary rule (run 24 Dec 2026)

**Failed.** Over 7 to 24 Dec it ended at 0.683 of its start, against 0.864 for holding Bedrock, with 15 moves. It lost in the second half too (0.851 against 1.074). Holding all four in equal parts ended at 0.937. Every look back and margin in the sensitivity table also ended below Bedrock. Chasing whichever composite rose most buys after the rise and pays 0.8% each time. It does not ship. Log: [momentum-log.json](../../replay/rotation/momentum-log.json).

## Addendum one: move only for a reason you can read, written before the run

A rule that switches because a price rose gives no reason a holder can check. This one switches only for a reason a holder can check on Montra.

**The signal: what you get for your HYPE.** A composite's pool can trade above or below what its basket really holds. Montra publishes both: the pool price and the basket's value. Buying a composite whose pool sits below its basket gets more of the basket for each HYPE, and a holder who takes out in kind receives that basket.

**The rule.** Once a day, for each healthy composite (pool depth at least 5 HYPE, made by Montra), compute its premium: pool price over basket value, minus one.

- Hold the composite with the lowest premium.
- Move only if its premium is at least 1 percentage point below the one held, so the move pays for its 0.8% cost.
- Every move is published with its reason: "Moved from A to B: A's pool sat X% above its basket, B's sat Y% below."

**Data.** Montra's daily basket value in USD for each composite, turned into HYPE with the same hour's HYPE price from the pool candles, against the pool close in that hour. The rule starts in Bedrock. Window as above.

**Pass mark.** It passes if it ends above holding Bedrock, measured at basket value (what a holder takes out in kind), over the whole window and the second half. The result at pool prices is reported too.

## Result of addendum one (run 24 Dec 2026)

**Passed.** Over 7 to 24 Dec, 18 daily looks and 12 moves, the rule ended at 1.230 of its start at basket value (1.223 at pool prices), against 0.904 for holding Bedrock. On the second half alone (from 15 Dec) it ended at 1.084 against 1.050. It also ended above holding any one of the four: Compute 1.028, Elon 0.987, Megacap 0.937. Log with every move and its reason: [gap-log.json](../../replay/rotation/gap-log.json).

**How far to trust it.** The history is rough. Montra publishes one basket value a day, not by the hour, so each day's premium here pairs a daily value with an hourly pool price and HYPE's dollar price from a nearby hour. For today this method reads Bedrock 1.6 points lower than Montra's own live premium. Some moves above may have been made on that noise, so take 1.23 as a ceiling, not a forecast. The live bot does not use this method: it reads each composite's premium straight from Montra at the moment it decides.

## Addendum two: hold all four at once, weighted by the same signal, written before the run

Date: 24 Dec 2026, before this run.

**Question.** Instead of resting in one composite, should resting money hold all four of Montra's deep composites at once, a basket of baskets, leaning toward the ones whose pools are cheapest against their baskets?

**The rule.** Once a day, rank the healthy composites by premium (pool price over basket value), cheapest first. Target weights by rank: 40%, 30%, 20%, 10% of resting money. Rebalance to those targets only when the composite ranked cheapest is at least 1 point cheaper than the one holding the biggest weight now; otherwise let the weights drift. Cost: 0.8% on the share of money that changes hands in a rebalance (half the sum of the weight changes, each side paying a 0.3% pool fee plus impact).

**Compared with.** The one-composite rule above (addendum one), holding Bedrock, and holding all four in equal parts with no rebalancing. Same data, same window, same start in Bedrock for the one-composite rule; the four-way mix starts at its first day's targets and pays that first entry's cost.

**Measures.** End value at basket value and at pool prices, number of rebalances, cost paid, and the worst drop from a high on the daily path at basket value.

**What gets built.** The mix is built (switched off) only if it ends at or above the one-composite rule at basket value, or within 2 points of it with a smaller worst drop. Otherwise it is not built, and the result is published here either way.

## Result of addendum two (run 24 Dec 2026)

**Not built.** Over 7 to 24 Dec, holding all four weighted 40/30/20/10 by premium ended at 1.048 at basket value (1.041 at pool prices), with 11 rebalances, 3.4% of value paid in costs and a worst drop of 8.2%. The one-composite rule ended at 1.230 with 12 moves, 10.7% paid in costs and a worst drop of 7.6%. Holding all four in equal parts ended at 0.964 (worst drop 8.9%), and Bedrock alone at 0.904 (worst drop 17.8%). The mix pays less in fees, but it keeps most of its money in composites that are not the cheapest, so it collects less of the gap, and its worst drop was not smaller. The daily history is rough, as said above, which flatters the one-composite rule more than the mix. Log: [mix-log.json](../../replay/rotation/mix-log.json).

## Addendum three: is the one composite result real, and does holding all four hold up without the daily value? Written before the run

Date: 24 Dec 2026, about 12:00 UTC, before this run.

**Why.** The one composite rule ended at 1.230. Its signal pairs a basket value Montra publishes once a day with an hourly pool price. The gaps it measured swing between about 9 points above and 8 points below from one day to the next, while Montra's own live gap for the same four composites sat between 0.39 and 0.62 points above on 24 Dec. If most of the measured gap is the mismatch in time between the two numbers, the result is not something the live bot can earn, because the live bot reads Montra's own gap.

**Check one: a day late.** The same rule and the same data, but each day's choice uses the gaps measured the day before. It trades at that day's pool price and pays the same 0.8% a move. A real gap that takes time to close should survive a day's delay.

**Check two: how big the gaps are.** Count the measured gaps, over all days and all four composites, that are more than 1.5 points from zero.

**Check three: no daily value at all.** Every way to rest measured at pool prices only, start to end, from the hourly candles: the one composite rule, Bedrock alone, and all four in equal parts.

**Check four: all four in equal parts, kept equal.** Resting money holds the four in equal parts. Once a day, if any one is more than 5 points away from its quarter, all four are set back to a quarter, paying 0.8% on the money that changes hands. Measured at pool prices, with its worst drop on the daily path. Entry from Bedrock pays 0.8% on the three quarters that change hands.

**What the result decides.**

- If the day late rule ends below all four in equal parts at pool prices, or more than half of the measured gaps are over 1.5 points, the 1.230 is treated as made by the data and is taken off the site, the README and the entry text. The one composite rotation stays switched off.
- All four in equal parts is built as the way to rest only if it ends above Bedrock alone at pool prices and its worst drop is smaller. Otherwise resting stays in Bedrock.

Results are published here whichever way they fall.

## Result of addendum three (run 24 Dec 2026, about 12:10 UTC)

Data pulled again from Montra at 12:00 UTC, a few hours after the first runs. Code: [check.py](../../replay/rotation/check.py). Log: [check-log.json](../../replay/rotation/check-log.json).

| Way to rest, at pool prices, 7 to 24 Dec | End value | Moves | Worst drop |
|---|---|---|---|
| One composite, today's gaps (the rule as first run, on the new pull) | 1.187 | 10 | 4.4% |
| One composite, the same gaps a day late | 0.925 | 10 | 9.7% |
| All four in equal parts, never moved | 0.952 | 0 | 5.8% |
| All four in equal parts, entered from Bedrock and kept equal | 0.946 | 0 resets | 5.8% |
| Bedrock alone | 0.898 | 0 | 16.7% |

Each alone ended at: Bedrock 0.898, Megacap 0.921, Elon 0.973, Compute 1.016.

**Check one: failed.** A day late, the one composite rule ends at 0.925, below all four in equal parts (0.952). Its whole gain needs the gap and the trade to sit in the same hour of the same day's data. The same rule on data pulled a few hours later ended at 1.187 with 10 moves, not 1.230 with 12.

**Check two.** 36 of 72 measured gaps are more than 1.5 points from zero, the largest 8.3 points. On many days all four gaps swing the same way together (7 Dec: all four between 2 and 8 points above; 18 Dec: all four between 3.5 and 8.3 points below), which is what a mismatch between the daily dollar value and the hourly HYPE price looks like, not four separate pools mispriced at once. Montra's own live gaps for the four on 24 Dec sat between 0.39 and 0.62 points above, within a quarter point of each other.

**What this decides.** The 1.230 was made by the data. It is not something the live bot can earn: the live bot reads Montra's own gap, where the four sit a fraction of a point apart, so a one point band would almost never move. The one composite rotation stays switched off.

**All four in equal parts passes both marks.** It ended above Bedrock alone at pool prices (0.946 after paying to enter, against 0.898) and its worst drop was about a third of Bedrock's (5.8% against 16.7%). It never drifted 5 points from equal, so it paid only its entry. This needs no signal: it is four baskets where there was one. It is built as the way to rest.

## Addendum four: lean the four baskets toward the strongest

Date: 24 Dec 2026, about 11:20 UTC, written before the run. The vault moved into all four baskets in equal parts today. The owner's question: equal parts is four baskets bought and held, so should the stronger basket carry more weight, with the reason on show?

**Data.** The same pull as addendum three (Montra's hourly pool candles for the four composites, pulled 24 Dec). Pool prices in HYPE only: no daily dollar value is used anywhere, since that is what broke the one composite rule.

**The rule (primary).**

- Strength of a basket is its pool price now over its pool price 3 days earlier.
- Once a day at 00:00 UTC the four are ranked by strength. The money resting in baskets is aimed at 40%, 30%, 20% and 10%, strongest first. A basket with no price 3 days back is ranked as flat.
- Nothing moves unless some basket is more than 5 points from its aim. Then all four are set to their aims, and 0.8% is paid on the money that changes hands.
- It starts from Bedrock alone on 7 Dec and pays 0.8% on what it sells to enter, the same as the equal parts test.

**Compared, on the same daily grid and at the same costs.** All four in equal parts, kept equal with the same 5 point rule; Bedrock alone.

**Checks.**

1. A day late: each day's ranking is the one from the day before.
2. Other lookbacks: 2 days and 5 days in place of 3.
3. The opposite lean: 40% to the weakest, 10% to the strongest. If this does as well, strength is not what is paying.

**What the result decides.** The lean replaces equal parts as the way to rest only if all of these hold:

- the primary ends above equal parts, on time and a day late;
- at least one of the other two lookbacks also ends above equal parts;
- the opposite lean ends below equal parts;
- its worst drop is smaller than Bedrock alone's.

If any one fails, resting stays in equal parts and the result is published here as it fell. Eighteen days is a short window, so a pass means "not worse, with a reason on show", not a promise of return.

## Result of addendum four (run 24 Dec 2026, about 11:25 UTC)

Run once, on the pull named in the plan. Code: [lean.py](../../replay/rotation/lean.py). Log: [lean-log.json](../../replay/rotation/lean-log.json). This run steps at 00:00 UTC each day, so its equal parts and Bedrock figures differ a little from addendum three, which stepped at the hour of Montra's daily value.

| Way to rest, at pool prices, 7 to 24 Dec | End value | Moves | Cost paid | Worst drop |
|---|---|---|---|---|
| All four in equal parts, kept equal | 0.931 | 1 | 0.6% | 7.5% |
| Lean to the strongest, 3 days (primary) | 0.906 | 14 | 2.2% | 9.1% |
| Lean, 3 days, a day late | 0.886 | 13 | 2.1% | 12.2% |
| Lean, 2 days | 0.879 | 17 | 3.0% | 11.6% |
| Lean, 5 days | 0.910 | 12 | 1.8% | 8.5% |
| Opposite lean (most to the weakest), 3 days | 0.910 | 14 | 2.3% | 11.0% |
| Bedrock alone | 0.868 | 0 | 0 | 18.4% |

**The lean fails.** The primary ends below equal parts (0.906 against 0.931), no other lookback beats equal parts, and leaning the opposite way does as well as leaning to the strongest (0.910 against 0.906). So over these eighteen days strength did not carry from one day to the next: the ranking changed 12 to 17 times, and each change paid the pools 0.8% on what moved. Before costs the lean and equal parts are within a point of each other; the trading is the whole difference.

**What this decides.** Resting stays in equal parts. Every way of holding the four beat Bedrock alone, and equal parts did it with the fewest moves and the smallest worst drop.
