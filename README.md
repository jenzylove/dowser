<div align="center">

<img src="docs/media/brand/mark.svg" width="76" alt="Dowser" />

# Dowser

**A Montra composite that rebuilds itself.**

A Montra composite is a fixed basket. Dowser makes one that moves. It is one token, DOWSER, that holds one Montra composite and changes it by rule: when a new launch draws a real crowd in its first two minutes, Dowser opens a new composite from Montra's own factory with that coin inside and moves every holder into it in one transaction.

[![Live site](https://img.shields.io/badge/live-dowser.vercel.app-1648ff)](https://dowser.vercel.app)
[![Watch the demo](https://img.shields.io/badge/demo-watch%20the%202%20minute%20video-1648ff)](https://x.com/dowserhq/status/2136092499235975540)
[![Vault on Elysium](https://img.shields.io/badge/vault-live%20on%20Elysium-1648ff)](https://elysium.kinetiq.xyz/address/0xd0a2114F6A382d2150eC343470f6C4588029dA90)
[![CI](https://github.com/jenzylove/dowser/actions/workflows/ci.yml/badge.svg)](https://github.com/jenzylove/dowser/actions/workflows/ci.yml)
[![Montra Holidays](https://img.shields.io/badge/Montra%20Holidays-Composites-0a0e1e)](https://composites.montramarkets.xyz/competition)
[![License: MIT](https://img.shields.io/badge/license-MIT-0a0e1e)](LICENSE)

<img src="docs/media/hero.png" alt="Dowser: a Montra composite that rebuilds itself" width="100%" />

</div>

## Live on Elysium mainnet

1. **Seven Montra composites so far, one transaction each.** Every buy, sale and rest step opened a new composite from Montra's factory and moved the whole vault into it. All seven are on chain and open on Montra: [DWSR7](https://composites.montramarkets.xyz/c/0xc13f6807c4f400f08a7185e263c5faffe4cd7849) holds the vault now.

2. **A launch bought and sold by rule, with nobody pressing a button.** On 24 Dec 2026 ELYPEPE drew 102 buyers in two minutes at 1.28x. The bot bought it four seconds after the check ([transaction](https://elysium.kinetiq.xyz/tx/0xc79f1b75d50f93b8e4156f96d69d67681803f6a574af51059ba06006c52a3cb6)) and sold it six hours later by its time rule ([transaction](https://elysium.kinetiq.xyz/tx/0x436281f367235761a07fe36ace97cf3744f7d8972facf19fc93db06caaa76904)).

3. **A basket of baskets that anyone can leave.** Between launches the vault rests in Bedrock, Elon, Megacap and Compute, Montra's own composites. Any holder can take their share out in kind at any moment, with no keeper and no permission.

## Start here

| | Where | Wallet needed |
|---|---|---|
| Watch the demo, two minutes | [Demo video on X](https://x.com/dowserhq/status/2136092499235975540) | No |
| The site | [dowser.vercel.app](https://dowser.vercel.app) | No |
| See how Dowser judges any coin | [Check a coin](https://dowser.vercel.app/demo) | No |
| Every check and every trade, live | [Trades](https://dowser.vercel.app/moves) | No |
| How the rule was tested | [Proof](https://dowser.vercel.app/proof) | No |
| Put in HYPE, get DOWSER | [Vault](https://dowser.vercel.app/vault) | Yes |
| The vault's composites on Montra | [composites.montramarkets.xyz](https://composites.montramarkets.xyz), search "Dowser" | No |
| Contracts and transactions | [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) | No |

## Built on Montra composites

A Montra composite is a fixed basket. Dowser makes one that moves.

The vault never keeps a loose list of coins. It holds exactly one composite at a time, made by Montra's own factory. When Dowser buys or sells, the desk creates the next composite, moves the whole vault into it and records it in an on chain lineage, all in one transaction.

- Every state the vault has ever been in is a real composite you can open on Montra, hold or redeem on its own.

- Bedrock, Elon, Megacap and Compute are themselves Montra composites, so the composite the vault holds is a basket of baskets, and it changes itself by rule. On 24 Dec 2026 the bot opened [DWSR5](https://composites.montramarkets.xyz/c/0x512323f073e68f27888d1edb05337be8a63b2e07): 60% cash and 10% each in Bedrock, Elon, Megacap and Compute. That evening it bought its first launch by rule, ELYPEPE, with 102 buyers at 1.28x, and opened [DWSR6](https://composites.montramarkets.xyz/c/0x6eECb982fDdBE425E1Df04F716E2217366121A91) to hold it ([transaction](https://elysium.kinetiq.xyz/tx/0xc79f1b75d50f93b8e4156f96d69d67681803f6a574af51059ba06006c52a3cb6)). Six hours later its rule sold it and opened [DWSR7](https://composites.montramarkets.xyz/c/0xC13F6807c4F400f08a7185e263c5fAFfe4CD7849) ([transaction](https://elysium.kinetiq.xyz/tx/0x436281f367235761a07fe36ace97cf3744f7d8972facf19fc93db06caaa76904)). The composite it holds right now is always on the [Trades](https://dowser.vercel.app/moves) page.

- Deposits go through Montra's zap, so HYPE becomes composite shares and then DOWSER in one step.

- Withdrawals pay out in kind, the same way a composite redeems, or are sold back to HYPE through Montra's zap in the same sitting.

- DOWSER is a share of the vault. New DOWSER is made only when HYPE comes in and it is burned on the way out, so nobody's share is watered down.

## The problem

Montra launches hundreds of coins every day, and tens of thousands in a busy week. The few that run do it in minutes, while you are still reading the chart.

Nobody can watch every launch. Dowser watches all of them, day and night.

## What Dowser does

Dowser is one vault token, DOWSER. You put in HYPE, and a bot does the part a person cannot do fast enough.

1. **Watch.** Every new Montra launch is picked up the moment it lands.

2. **Check at two minutes.** Have at least 50 different people bought it, and is the price still under 1.5x the launch price? Two yes answers mean buy. Dowser buys before the run, never after it.

3. **Buy into a new composite.** One equal slot of the vault's cash, up to five coins at once. The vault moves into a brand new Montra composite that holds its cash, its four Montra baskets and every coin it owns, in one transaction.

4. **Sell fast.** At 5x, at half, 30% below the highest price since the buy, or after 6 hours. Each sale opens another composite.

5. **Rest between launches.** While it waits, the vault keeps 40% in Montra's four deep composites (Bedrock, Elon, Megacap and Compute) in equal parts, and 60% in cash for the next buy. The bot sets the four back to equal by rule when one drifts five points. On 7 to 24 Dec this way of resting had a third of the worst drop of Bedrock alone, 5.8% against 16.7% ([how it was chosen](docs/spikes/rotation.md)).

6. **Leave any time.** Take everything out as HYPE in three confirmations, or take the cash and coins themselves. Nobody has to approve it.

```
launch ──▶ two minutes: 50 buyers and under 1.5x? ──▶ buy: new composite, vault moves in
                                                          │
  cash + 4 baskets, ready for the next one ◀── sell: new composite ◀── 5x / 0.5x / 30% off the high / 6 h
```

<img src="docs/media/check.png" alt="The check card: Dowser replays a coin's first two minutes and says whether it would have bought" width="100%" />

## Tested before it touched money

The rule was shaped on two weeks of real Montra launches, then locked and run once on a third week it had never seen. It passed.

| Week | Role | Launches | Trades | Per trade, after fees |
|---|---|---|---|---|
| 10 to 17 Nov 2026 | used to shape the rule | 44,867 | 79 | up 5.8% |
| 24 Nov to 1 Dec 2026 | used to shape the rule | 34,803 | 110 | up 3.2% |
| **1 to 8 Dec 2026** | **never seen before, run once** | **64,684** | **88** | **up 4.9%** |

Each figure is the average result per trade after a 1% fee each way, with Dowser buying and selling within seconds, the way it runs live. The plan and the pass mark were committed before week three was opened: [plan and result](docs/replay/PREREG-fast-tune.md).

**A quiet week.** A fourth week, 15 to 22 Dec 2026, had a tenth of the launches. The rule made 5 trades and came out flat less fees (0.983x per trade). It stays out when there is no crowd.

**Checked against a second source.** CoinGecko indexes the same launch pools on its own. Of the 277 buy prices in those three weeks, 255 sit inside CoinGecko's one minute price range and the rest are within 6%. All 50 launches the test counted as dead are dead there too. Code: [crosscheck.py](replay/fast/crosscheck.py).

**The bar is the edge.** A lower bar was tested too. At 30 buyers the rule trades two to three times as often and loses money in two of the three weeks. At 50 it gains in all three. So the bar stays at 50.

The full research trail, every plan and every run, is in [docs/replay](docs/replay), with notes in [NOTES.md](docs/replay/NOTES.md).

## Only you can take money out

| Rule | Where |
|---|---|
| Only the holder can take a share out. No owner, no fee, no pause, no upgrade on the vault | `DowserVault` |
| Withdraw any time, in kind, with nobody's permission | `DowserVault.withdrawInKind` |
| Every buy must land within 10% of the pool's 60 second average, recorded on chain | `PriceGuard._checkHop` |
| Every sale into HYPE must meet the bot's minimum, or the vault refuses it | `DowserVault._isCashOut` |
| What is left over after a move must be small | `PriceGuard._afterMint` |
| Only the desk may move the vault, and only its owner may use the desk | `DowserVault.roll`, `DowserDesk` |

Who can do what, what the contracts enforce, and what the bot's key could do if it were stolen, is in [SECURITY.md](SECURITY.md) and the [threat model](contracts/docs/THREAT_MODEL.md).

## What is live

| Part | Status |
|---|---|
| Vault, desk, lineage, price recorder | Live on Elysium mainnet ([addresses](docs/DEPLOYMENTS.md)) |
| Trading bot | Running day and night on the live vault ([live feed](https://dowser-keeper-production.up.railway.app/state.json)). It checks every launch as it lands, opened DWSR4 and DWSR5 by rule to rest 40% across Montra's four deep composites, and on 24 Dec 2026 bought its first launch by rule: ELYPEPE, 102 buyers at 1.28x, bought four seconds after the check in DWSR6 ([transaction](https://elysium.kinetiq.xyz/tx/0xc79f1b75d50f93b8e4156f96d69d67681803f6a574af51059ba06006c52a3cb6)), then sold by its six hour rule into DWSR7 ([transaction](https://elysium.kinetiq.xyz/tx/0x436281f367235761a07fe36ace97cf3744f7d8972facf19fc93db06caaa76904)). DWSR7 is open now |
| Buy and sell through the desk | Done on mainnet with a real coin, bought and sold through the desk as a test, each step a new composite |
| Rest in Montra's four composites between launches | Live since 24 Dec 2026. The bot opened round 4 by rule, 60% cash and 40% Bedrock ([transaction](https://elysium.kinetiq.xyz/tx/0x4d293edd43b6925bb531879315a7a5bfc0e60d11b01e924331798dea394471c8)), then round 5 by rule, 60% cash and 10% each in Bedrock, Elon, Megacap and Compute ([transaction](https://elysium.kinetiq.xyz/tx/0xdb27803ef670572b4526dfe3391c12e74ef3158fee57e2fe81246262fab3710d)) |
| Why four in equal parts | Tested on 7 to 24 Dec against Bedrock alone, one composite at a time and a lean to the strongest, each plan written down before its run. Equal parts kept 0.95 of its HYPE against 0.90 for Bedrock alone, with a worst drop of 5.8% against 16.7% ([why this rule](docs/spikes/rotation.md), [plans and results](docs/replay/PREREG-rotation.md)) |
| Deposit through Montra's zap | Done on mainnet from the site's own code |
| Full exit | Done on mainnet in one transaction |
| Take out as HYPE | On the site. Run end to end on a fork of mainnet ([record](docs/spikes/reserve.md)) |
| Coin checker | Runs in your browser on Montra's public API |
| Tests | 69 on the contracts, 147 on the bot and the research code |

## Try it in five minutes

No wallet and no keys needed.

1. Open the [site](https://dowser.vercel.app) and scroll to "Pick a coin". Tap a coin and read how Dowser judged its first two minutes.

2. Open [Check a coin](https://dowser.vercel.app/demo) and type any Montra coin. You see its buyers at two minutes, its price, the verdict, and where Dowser would have sold, replayed over the coin's real trades.

3. Open [Trades](https://dowser.vercel.app/moves). Every two minute check the live bot has made and every buy and sale with its transaction.

4. Open the vault's current composite on Montra from the [Vault](https://dowser.vercel.app/vault) page.

## What is in this repo

| Folder | What it holds |
|---|---|
| [`contracts/`](contracts) | The vault, the desk, the lineage, the price recorder and their tests (Foundry) |
| [`keeper/`](keeper) | The bot: watches launches, checks them at two minutes, buys, sells and publishes the live feed |
| [`web/`](web) | The site and the app (Vite, React, viem) |
| [`replay/`](replay) | The research: data pulls, the tuner and the test runs behind the rule |
| [`docs/`](docs) | Deployments, the research plans and results |

## Run it

```bash
npm install
npm test                                   # bot rule, planner and research code
cd contracts && forge test                 # contract tests on a fork of Elysium
DRY=1 npx tsx keeper/src/main.ts           # the bot in watch mode, feed on :8787
cd web && npm install && npm run dev       # the site
```

## Scope

Dowser trades launches quoted in HYPE on Montra's standard launch pool, up to five coins at once. One owner key runs the bot and the desk. Details are in [SECURITY.md](SECURITY.md).

## Built for

Montra Holidays, Composites track. Built in December 2026. MIT licensed.
