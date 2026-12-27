# Security

Dowser holds other people's money, so this page says plainly who can do what.

## Who can do what

| Who | Can | Cannot |
|---|---|---|
| A holder | Put in HYPE or composite shares. Take their share out at any moment, in kind, with no keeper and no permission | Touch anyone else's share |
| The keeper key (also the desk owner) | Roll the vault into a new Montra composite: buy a launch that passed the check, or sell a coin it holds. Choose the pool each trade goes through | Withdraw from the vault, mint DOWSER, pause, upgrade, charge a fee, or block a withdrawal |
| Anyone else | Read everything | Roll the vault or use the desk |

The vault has no owner, no fee, no pause and no upgrade path.

## What the contracts enforce on the keeper

1. **Buys are held to a recorded price.** Every buy must land within 10% of the pool's recorded 60 second average (`PriceGuard._checkHop`). The keeper cannot buy at a price it made up.

2. **A roll cannot skim.** Leftovers after a roll must be small (`PriceGuard._afterMint`).

3. **Sales carry a minimum.** Every sale into HYPE must carry the keeper's own minimum, or the vault refuses it (`DowserVault._isCashOut`).

## What you are trusting

Sales trust the keeper's minimum price. A coin that is dumping has to be sold in seconds, faster than an on chain average can follow, so the vault does not hold sales to the average. A keeper key that was stolen or careless could sell a held coin too cheaply. It could not withdraw, mint DOWSER or stop anyone leaving, but it could trade value away through a pool it controls: the contracts accept any pool with no hook, or with a hook Montra lists, and a sale into HYPE is held only to the keeper's own minimum. In one or two steps that could cost holders nearly all of the vault's value. The next vault will accept only a coin's own launch pool.

Buys trust the keeper's choice of coin. The 50 buyer and 1.5x check runs in the bot, not in the contracts. What the contracts hold a buy to is the price: within 10% of an average the recorder took over the last minute, and the recorder is poked by the bot itself. So a keeper key that was stolen or dishonest could spend the vault's cash on a coin of its own choosing, including one it launched. It still could not withdraw, mint DOWSER or stop anyone leaving.

The keeper and the desk are one key today. The rule it follows is fixed in code and every check, buy and sell is published with its transaction.

## How it was tested

1. 69 contract tests, run on a fork of the real Elysium contracts. They cover reentrancy, price manipulation against the recorded average, share maths and the gas of a full sixteen asset roll.

2. A real buy and sell on mainnet through the desk.

3. An exit drill on mainnet: every share taken out in one transaction with no keeper involved.

Addresses and transactions are in [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md).

## Known limits

Only launches quoted in HYPE with Montra's standard launch pool are traded. Up to five coins at once. Between launches 40% of the resting vault is held in Montra's own baskets, 10% each in Bedrock, Elon, Megacap and Compute, so that part follows their prices; the bot buys them only after recording their pool prices on chain, and the same price check as a launch buy applies. When the four drift apart, the bot sets them back to equal parts under the same check. The contracts have had an internal review, not an outside audit. Meme coins can go to zero.

## Reporting a problem

Message @JDollar7 on Telegram. Please do not open a public issue for anything that puts funds at risk.
