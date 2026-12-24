# Rotation between Montra's composites

Date: 24 Dec 2026.

## What it does

Between launches, 40% of resting money sits in one of Montra's own composites. Once a day the bot compares the four with real pools (Bedrock, Elon, Megacap, Compute). Each composite's pool can trade above or below what its basket really holds, and Montra publishes both. Resting money sits in the healthy one whose pool is cheapest against its basket, and moves only when another is at least one point cheaper, so the move pays for its two pool fees.

A composite is left out when its pool depth is under 5 HYPE, its pool is more than 1.5% above its basket, part of its basket has no fresh price, or Montra does not trust its value.

A move is two desk steps, each a new composite: leave the old reserve for cash (held to 98% of its pool price), then rest in the new one (after recording its pool for 75 s, so the buy passes the vault's price check). Every look and every move is published in the bot's feed with its reason in words, and the site shows it.

## Correction: the 1.23 was an error in the test

An earlier version of this page said this rule ended at 1.230 on 7 to 24 Dec, against 0.904 for Bedrock alone. That figure was wrong, and the rule stays switched off.

**What went wrong.** The test measured each composite's gap by setting its hourly pool price in HYPE against a basket value Montra publishes once a day in dollars, turned into HYPE at that hour's price. Most of the gap it measured was the time and currency mismatch between those two numbers, not a real discount. Half of the measured gaps were over 1.5 points, up to 8.3, and on many days all four swung the same way together. Montra's own live gaps for the four sat between 0.39 and 0.62 points on 24 Dec, within a quarter point of each other.

**The fair test.** Run on pool prices alone, with each day's choice made on the gaps from the day before, the rule ends at 0.925, below holding all four ([addendum three](../replay/PREREG-rotation.md)).

| Way to rest, 7 to 24 Dec, pool prices | End value | Worst drop |
|---|---|---|
| **All four in equal parts** | **0.95** | **5.8%** |
| This rule, one at a time, signal a day late | 0.925 | 9.7% |
| Bedrock alone | 0.90 | 16.7% |
| Basket whose holdings rose most over 3 days, decided a day before | 0.86 | 14.2% |
| Basket whose holdings rose most over 7 days, decided a day before | 0.80 | 20.2% |
| Whichever composite rose most in the last day, every 6 hours | 0.68 | |

So resting money is spread across all four in equal parts (`SPREAD=1`), and this one at a time rule is kept in the code, switched off. The two "holdings rose most" rows test picking a basket by what it holds ([holdings.py](../../replay/rotation/holdings.py), [log](../../replay/rotation/holdings-log.json)); both lost to Bedrock.

## How it was tested

1. On past prices, 7 to 24 Dec 2026, written down before the run: [PREREG-rotation.md](../replay/PREREG-rotation.md). The first rule tried, "hold whatever rose most", failed and was dropped. This rule passed at first, on data that turned out to be flawed.
2. The gap was then retested fairly, and the rule failed: see the correction above.
3. Unit tests: `keeper/test/rotate.test.ts`. The four pool ids are checked against Montra's API.
4. Read against Montra's live API on 24 Dec 2026 at 08:24 UTC: Bedrock +0.53%, Elon +0.64%, Megacap +0.48%, Compute +0.40%. The rule said: stay in Bedrock, Compute is only 0.13 points cheaper.

## If it is ever switched on

Run the fork drill once. It leaves Bedrock and rests in another composite on a local copy of mainnet, using the bot's own planner and sender:

```
anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill-rotate.ts COMPUTE
```

It ships switched off, and the fair test above gives no reason to switch it on.
