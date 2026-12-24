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

The same rule with a 12 and 48 hour look back, and with a 1 and 4 point margin. These only show how sensitive the result is. The rule above is the one that ships, pass or fail, and the table is published either way.
