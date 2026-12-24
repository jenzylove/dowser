# Resting in Montra's four composites

Date: 24 Dec 2026.

## What it does

Between launches, 40% of resting money sits in Montra's four composites with real pools (Bedrock, Elon, Megacap, Compute), a quarter of it in each. The other 60% stays in cash for the next launch that passes the check.

Once every ten minutes, while nothing is being bought or sold, the bot looks at the four. It acts in two cases: the baskets together have fallen under 35% of resting money, or one basket is more than five points away from its quarter. Then one desk step sets all four back to equal: what is over its share is sold, what is under is bought, and the vault moves into a new Montra composite that holds the result. Every step is published in the bot's feed with its reason in words, and the site shows it.

Each buy is checked against that pool's recorded price, so the bot records all four pools for 75 s before a step. A sale must bring in at least 98% of the pool price.

## Live

Round 5, 24 Dec 2026 11:08 UTC, by rule: the bot sold three quarters of its Bedrock and bought Elon, Megacap and Compute in one transaction ([transaction](https://elysium.kinetiq.xyz/tx/0xdb27803ef670572b4526dfe3391c12e74ef3158fee57e2fe81246262fab3710d)). The vault moved into [Dowser 5](https://composites.montramarkets.xyz/c/0x512323f073e68f27888d1edb05337be8a63b2e07): 60% cash and 10% each in the four. The whole step cost 0.25% of the vault.

A launch coin still gets its slot. The cash is untouched by resting, and when a launch passes the check the next composite holds the cash, the four baskets and the coin together.

## Why this rule

Every way to rest was tested on the same days, 7 to 24 Dec 2026, at the prices the pools really traded at, and each plan was written down before its run ([plans and results](../replay/PREREG-rotation.md)).

| Way to rest | End value | Moves | Worst drop |
|---|---|---|---|
| **All four in equal parts, kept equal (this rule)** | **0.946** | **1** | **5.8%** |
| Bedrock alone | 0.898 | 0 | 16.7% |
| One composite at a time, cheapest against its basket, acting a day after the reading | 0.925 | 10 | 9.7% |
| Lean to the strongest of the four, 40/30/20/10 | 0.906 | 14 | 9.1% |
| Whichever composite rose most in the last day, every 6 hours | 0.683 | 15 | |

End values start from 1 and are in HYPE. The lean row is from a run that steps at midnight UTC, where equal parts ended at 0.931 and Bedrock alone at 0.868.

- **Four baskets fall less than one.** They do not all drop on the same day, so the worst drop was about a third of Bedrock's.
- **Rules that move a lot pay the pools.** Every move costs about 0.8% of what changes hands. The lean changed its ranking 14 times and paid 2.2%; leaning the opposite way did just as well, so strength did not carry from one day to the next.
- **One at a time looked best at first** (1.23), but only when the reading and the trade sat in the same hour of the same day's data. A day later it ended at 0.925.

Equal parts needs no signal, moves least, and is the only one that passed its plan.

## How it was tested

1. On past prices, written down before each run: [PREREG-rotation.md](../replay/PREREG-rotation.md), addenda three and four.
2. Unit tests: `keeper/test/spread.test.ts`. The four pool ids are checked against Montra's API.
3. On a local copy of mainnet, with the bot's own planner and sender and the site's own deposit code: the step itself, a stranger's deposit and take out as HYPE, a launch coin bought and sold with all four held, and an exit in kind.

```
anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill-spread.ts
```

The bot runs it with `RESERVE=1 SPREAD=1`.
