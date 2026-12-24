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
