# Rotation between Montra's composites

Date: 24 Dec 2026.

## What it does

Between launches, 40% of resting money sits in one of Montra's own composites. Once a day the bot compares the four with real pools (Bedrock, Elon, Megacap, Compute). Each composite's pool can trade above or below what its basket really holds, and Montra publishes both. Resting money sits in the healthy one whose pool is cheapest against its basket, and moves only when another is at least one point cheaper, so the move pays for its two pool fees.

A composite is left out when its pool depth is under 5 HYPE, its pool is more than 1.5% above its basket, part of its basket has no fresh price, or Montra does not trust its value.

A move is two desk steps, each a new composite: leave the old reserve for cash (held to 98% of its pool price), then rest in the new one (after recording its pool for 75 s, so the buy passes the vault's price check). Every look and every move is published in the bot's feed with its reason in words, and the site shows it.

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
