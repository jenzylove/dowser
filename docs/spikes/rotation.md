# Rotation between Montra's composites

Date: 24 Dec 2026.

## What it does

Between launches, 40% of resting money sits in one of Montra's own composites. Once a day the bot compares the four with real pools (Bedrock, Elon, Megacap, Compute). Each composite's pool can trade above or below what its basket really holds, and Montra publishes both. Resting money sits in the healthy one whose pool is cheapest against its basket, and moves only when another is at least one point cheaper, so the move pays for its two pool fees.

A composite is left out when its pool depth is under 5 HYPE, its pool is more than 1.5% above its basket, part of its basket has no fresh price, or Montra does not trust its value.

A move is two desk steps, each a new composite: leave the old reserve for cash (held to 98% of its pool price), then rest in the new one (after recording its pool for 75 s, so the buy passes the vault's price check). Every look and every move is published in the bot's feed with its reason in words, and the site shows it.

## Why this rule

Four ways to rest were tested on the same days, 7 to 24 Dec 2026, each written down before it was run ([plan and results](../replay/PREREG-rotation.md)):

| Way to rest | End value | Moves | Paid in fees | Worst drop |
|---|---|---|---|---|
| **One composite at a time, cheapest against its basket (this rule)** | **1.230** | **12** | **10.7%** | **7.6%** |
| All four at once, 40/30/20/10 by the same signal | 1.048 | 11 | 3.4% | 8.2% |
| All four in equal parts, never moved | 0.964 | 0 | 0 | 8.9% |
| Bedrock alone, as the bot does today | 0.904 | 0 | 0 | 17.8% |
| Whichever composite rose most in the last day, every 6 hours | 0.683 | 15 | 0.8% a move | |

End values are at basket value, what a holder takes out in kind, starting from 1.

- **Chasing what rose most loses**, because it buys after the rise and pays to do it.
- **Holding all four pays the least in fees but keeps most of its money where the gap is smallest**, so it collects less of it, and its worst drop was not smaller.
- **One at a time wins**: the money sits where its HYPE buys the most basket, and moves only when the gap pays for the move.

The reason for each move is one a holder can check on Montra: the composite's pool price against what its basket holds, both published by Montra.

**What to be careful with.** Montra publishes one basket value a day, so the past gaps are rough: for 24 Dec the test's method read Bedrock 1.6 points below Montra's own live figure. Some past moves may have been made on that noise, which flatters this rule more than the mix. Take 1.23 as a best case, not a forecast. The live bot reads Montra's own premium at the moment it decides.

## How it was tested

1. On past prices, 7 to 24 Dec 2026, written down before the run: [PREREG-rotation.md](../replay/PREREG-rotation.md). The first rule tried, "hold whatever rose most", failed and was dropped. This rule passed.
2. Unit tests: `keeper/test/rotate.test.ts`. The four pool ids are checked against Montra's API.
3. Read against Montra's live API on 24 Dec 2026 at 08:24 UTC: Bedrock +0.53%, Elon +0.64%, Megacap +0.48%, Compute +0.40%. The rule said: stay in Bedrock, Compute is only 0.13 points cheaper.

## Before switching it on

Run the fork drill once. It leaves Bedrock and rests in another composite on a local copy of mainnet, using the bot's own planner and sender:

```
anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill-rotate.ts COMPUTE
```

Then start the bot with `RESERVE=1 ROTATE=1`. It ships switched off.
