<div align="center">

<img src="web/public/favicon.svg" width="72" alt="Dowser" />

# Dowser

**One token that buys what Montra is running on, two minutes in, and sells before it dies.**

[![Live on Elysium](https://img.shields.io/badge/live-Elysium%2099901-1f6f5c)](https://elysium.kinetiq.xyz/address/0xd0a2114F6A382d2150eC343470f6C4588029dA90)
[![Sealed test](https://img.shields.io/badge/sealed%20week%20three-1.049x%20per%20trade-1f6f5c)](docs/replay/PREREG-fast-tune.md)
[![Contract tests](https://img.shields.io/badge/contract%20tests-69%20passing-1f6f5c)](contracts/test)
[![Montra Holidays](https://img.shields.io/badge/Montra%20Holidays-Composites-c08a2e)](https://composites.montramarkets.xyz/competition)

[Site](https://dowser.vercel.app) · [Check any coin](https://dowser.vercel.app/demo) · [Proof](https://dowser.vercel.app/proof) · [Live feed](https://dowser-keeper-production.up.railway.app/state.json)

</div>

---

## The problem

Montra launched between 5,000 and 9,000 coins a day in the weeks we studied. In one November week, 40,300 of 44,104 launches had not one buyer in their first 30 minutes. The few that run, run early, and they run while you are still reading the chart.

So people do one of two things: buy late, after the move, or buy everything and hold the dead ones. Both lose.

## What Dowser does

Dowser is one vault token, DOWSER. Behind it a keeper does the part a person cannot do fast enough.

1. **Watch.** Every new launch is listed the moment it lands.

2. **Record.** At 40 seconds, any launch with 12 or more buyers gets its pool price recorded on chain every 10 seconds.

3. **Check at two minutes.** At least 50 different buyers, and the price no more than 1.5x its first trade. Pass means buy.

4. **Buy into a new composite.** One equal slot of the vault's cash, up to five coins at once. The vault rolls into a brand new Montra composite that holds cash plus every coin it owns, in one transaction.

5. **Sell within seconds.** At 5x the entry, at half the entry, 30% below the highest price since entry, or after 6 hours. Each sale opens another composite.

Every round of the vault is a real Montra composite, made by Montra's own factory, listed in order in an on chain lineage. Holders can leave at any moment with their share of every coin, or keep DOWSER and let it roll.

```
launch ──▶ 40 s: 12 buyers? record price ──▶ 2 min: 50 buyers, ≤1.5x? ──▶ desk.step: seed, create composite, roll vault
                                                                              │
                         cash only round ◀── desk.step ◀── 5x / 0.5x / 30% off peak / 6 h ◀─┘
```

## Why only on Montra

The vault never holds a list of coins of its own. It holds one composite at a time, and composites are what make that possible: a basket with a fixed recipe, minted and redeemed in kind, with routes from HYPE through Montra's zap. Dowser turns that into a basket that changes every time the market does, and each change is a new composite anyone can inspect, hold or redeem on its own.

## The proof

The rule was found on real history, not chosen by taste.

| Week | Role | Launches | On paper | Keeper reacts in seconds | Keeper waits 30 s |
|---|---|---|---|---|---|
| 10 to 17 Nov 2026 | tuned on | 44,867 | 1.343x | 1.058x | 1.015x |
| 24 Nov to 1 Dec 2026 | tuned on | 34,803 | 1.310x | 1.032x | 1.016x |
| **1 to 8 Dec 2026** | **sealed test, run once** | **64,684** | **1.097x** | **1.049x** | **1.009x** |

Mean multiple per trade after a 1% fee each way. The plan, the pass mark and the fill model were committed before week three was opened ([plan and result](docs/replay/PREREG-fast-tune.md)). It passed.

Read it honestly: most single trades lose a little (the median is 0.98x). A few runners carry the mean. And the edge exists only if the keeper is fast, which is why the contracts are built the way they are.

What went wrong on the way, and what we changed, is on the [proof page](https://dowser.vercel.app/proof): a winners only first sample, a counting bug that made pump and dumps look like runners, and an early fee we had assumed instead of measured.

## Safety in the contracts

| Rule | Where |
|---|---|
| Every **buy** must land within 10% of the pool's recorded 60 second average | `PriceGuard._checkHop` |
| Every **sale** into HYPE must carry the keeper's own minimum, or the vault refuses it | `DowserVault._isCashOut` |
| Leftovers after a roll must be small, so a roll cannot quietly skim the vault | `PriceGuard._afterMint` |
| Only the desk may roll the vault, only the owner may use the desk | `DowserVault.roll`, `DowserDesk` |
| No owner on the vault, no fee, no pause, no upgrade. Withdraw any time, in kind | `DowserVault` |

The trade off is stated plainly: sales trust the keeper's minimum price, because a coin that is dumping must be sold in seconds, faster than any on chain average can follow. Buys are held to the average. A test shows a sale into a 10% crash going through under the keeper's minimum, and the same test fails on the old all average design.

## Judge fast path

No wallet and no keys needed.

1. Open [Check any coin](https://dowser.vercel.app/demo), type any Montra coin. You see its buyers at two minutes against the bar of 50, its price against 1.5x, the verdict, and if it would have been bought, where Dowser would have sold and for how much, replayed over its real trades.

2. Open [Moves](https://dowser.vercel.app/moves). Every two minute check the live keeper has made, pass or fail and why, and every buy and sell with its transaction.

3. Open [the vault](https://dowser.vercel.app/vault). The current round, its composite address, the coins held, how far each is from its exits.

## What is real

| Part | Status |
|---|---|
| Vault, desk, lineage, recorder | Live on Elysium mainnet ([addresses](docs/DEPLOYMENTS.md)) |
| Buy and sell through the desk | Done for real: trial round trip on mainnet |
| Deposit HYPE through Montra's zap | Done for real from the site's own code |
| Keeper | Running 24/7 on Railway, live feed above |
| Rule and numbers | Replay of every launch in three weeks, sealed test |
| Coin checker | Runs in your browser on Montra's public API |

## Run it

```bash
npm install
npm test                                   # keeper rule and planner, engine
cd contracts && forge test                 # fork tests against Elysium
DRY=1 npx tsx keeper/src/main.ts           # keeper in watch mode, feed on :8787
python -I replay/fast/tune.py --test       # the sealed week three report (needs the replay cache)
```

## Scope and limits

Only launches quoted in HYPE with Montra's standard launch pool are traded. Up to five coins at once. Sales trust the keeper's minimum price, as above. The keeper and the desk are one owner key. A small vault pays gas that is large next to its slots, so results at tiny size are worse than the replay.

## Built for

Montra Holidays, Composites track. Built in December 2026.
