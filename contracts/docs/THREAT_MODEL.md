# Threat model: Dowser contracts

## Contracts

| Contract | Holds funds | Who can move funds |
| --- | --- | --- |
| DowserLineage | No | Nobody. The keeper can only append a round. |
| DowserMover | Only inside a call | The holder, for themselves |
| DowserPriceRecorder | No | Nobody. Anyone can poke. |
| DowserAutoMover | Only inside a call | The keeper, for holders who opted in, inside their price bound |
| DowserVault | Yes: shares of the current round, plus small idle dust | Each holder (withdraw their own share), the keeper (roll to the next round, price checked) |

None has an owner, a pause, an upgrade or a fee. The keeper is immutable and set at deploy.

## What is protected

The holder's assets during a move, and the vault's whole position between moves.

## Trust

| Party | Trusted for | Not trusted for |
| --- | --- | --- |
| Montra CompositeFactory (pinned in the lineage) | Saying which addresses are real composites | What their assets are |
| Uniswap v4 PoolManager (pinned) | Flash accounting, settlement | Prices |
| Montra registry `hooks()` | The list of hooks the mover will route through | Fair prices in those pools |
| Keeper | Choosing next round's composite. For the vault, also which coin a roll buys and the minimum a sale must fetch | Withdrawing, minting or holding funds. With the Mover it cannot move anything; with the vault it moves the whole position on each roll, inside the price check |
| Caller's swap list | Nothing. Checked, then bounded by `minNewShares` | |

## Threats and what stops them

### Reentrancy

Recipe coins are arbitrary ERC-20s and can run code on transfer.

- `move` and `moveWithPermit` take a transient lock (EIP-1153). A nested move reverts `Reentrant`. Tested with an attack token that reenters during the composite's redeem payment and during the mint pull (`test/DowserReentrancy.t.sol`).
- `unlockCallback` accepts only the pool manager, and only while the lock is held. A token calling it directly reverts `NotPoolManager`. The pool manager itself cannot be reentered: a second `unlock` reverts `AlreadyUnlocked`.
- `receive` accepts HYPE only from the pool manager or WHYPE, and only inside a move.
- The mover keeps no state a reentrant call could corrupt; all accounting is balances read at the moment.

### Malicious swap routes

The caller supplies paths. Each hop is checked before the unlock:

- Every currency a hop touches must be native HYPE, WHYPE or a coin of the old or new recipe (`TokenNotInRecipes`). The old and new share tokens are not in that set, so a route cannot sell the holder's shares.
- A hook must be zero or listed by Montra's registry (`HookNotListed`). A hook with return delta powers could still take value inside a swap; listed launch hooks are Montra's own.
- Tick spacing zero (not a v4 pool) is refused.
- Each hop must fill whole (`PartialFill`). Exact input hops must consume exactly the amount; exact output hops must deliver exactly the amount.
- A coin may be sold or bought in a move, never both (`RoundTrip`).
- The mover only spends what it holds: each swap is settled right after it runs, so it can never borrow from the pool manager. Anything a hop leaves unsettled reverts the whole unlock (`CurrencyNotSettled`).
- Per swap bounds (`limit`) are optional. The binding bound is `minNewShares`: whatever a bad route takes, the move reverts if the holder would get fewer new shares.

### Kept coins traded more than needed

A coin in both recipes should only move by the difference. On chain: once `minNewShares` is set, a sell of a coin the new recipe holds may not leave less than `previewMint(minNewShares)` needs of it (`OversoldKeptCoin`), and it may not also be bought. The test checks the exact amounts from Transfer logs.

### Lineage abuse

- Only the immutable keeper can append. No owner, no upgrade, no removal, no reorder.
- Only composites the pinned factory made (`isComposite`), and each only once.
- The mover moves only `from` to `lineage.next(from)`. A composite outside the lineage, or the latest round, reverts `NotInLineage`.
- A compromised keeper can append a bad composite. With the Mover, the holder still signs each move and sees the target composite before signing; funds cannot move without the holder's own call. With the vault there is no holder signature: the keeper's roll moves everyone, and what bounds it is PriceGuard (below) and nothing else. The keeper cannot pull anyone's shares in either.

### Leftover dust

After the mint, the mover sends its whole balance of every recipe coin, WHYPE, any stray old shares and all HYPE to the caller, then reads every balance again and reverts `Leftover` if anything remains. The new composite's approvals are reset to zero. Rounding goes against the minter by under one base unit per coin (Montra's rule); the mover mints the largest whole share count whose ceilings fit what it holds (fuzzed in `test/DowserMath.t.sol`).

### Sandwiching

The swaps run in public pools. A sandwich can take up to the gap between the quote and `minNewShares`, no more. Holders should quote right before sending and keep that gap small. Moves of rounds that keep most coins trade only small deltas, so there is little to sandwich.

### Fee on transfer, frozen and broken tokens

- A coin that delivers less than sent fails the pool manager settle or the composite's exact mint check. The whole move reverts; nothing is lost.
- A frozen old coin: pass its bit in `skipMask`. The composite leaves it behind and makes no call to it. The holder forfeits that coin's share to those who stay, as in any Montra redeem with a skip. The mover still calls `balanceOf` on it when sweeping; a coin whose `balanceOf` reverts cannot be moved and must be exited by a plain redeem.
- A frozen coin in the new recipe makes every mint fail; that round cannot be entered by anyone.

### Permit

`moveWithPermit` wraps the permit in try/catch, so a front run that uses the signature first does not block the move; the allowance it set is then used.

### What is out of scope

- Prices. The mover does not know them. The holder's `minNewShares` is the only price check.
- Whether a round's coins are good. That is the keeper's and the holder's call. For the vault it is the keeper's alone: the crowd and price check that picks a coin runs off chain, so a stolen or dishonest keeper key could buy a coin of its own choosing at the recorded price.
- Pools on other venues (Uniswap v3 shape), which the mover does not route through.


## DowserPriceRecorder

It keeps, for each pool, a ring of spot ticks read from the pool manager, at most one per block. A tick counts from when it is recorded until the next observation.

- **A price pushed and poked in the same transaction weighs nothing.** Its weight starts at the next second, and the move happens in the same second. Tested: a 600 tick push, then a poke, then a move. The TWAP did not move.
- **A push, poke and push back in one block still leaves a sample.** It weighs until the next honest poke. Measured on mainnet launch pools: about 0.03 HYPE of fees per tick of 30 minute TWAP move on EACCAT and UNSEEN, more on pools with higher hook fees. Moving the TWAP takes nothing on its own. It widens what someone who can also order a trade right before a roll could take. See SPIKE_TWAP.md.
- **Thin records are refused.** No observations, a window longer than the history, fewer than N observations in the window, or a gap over G seconds: `twapTick` reverts, and every check that needs it reverts with it. Funds never move on a thin record.
- **Spam is a denial of service, not a theft.** Anyone can poke every block. With 0.15 s blocks, the 4096 slot ring covers about 10 minutes of that, so TWAPs revert and rolls stop until honest pokes rebuild the window. Withdrawals never read the recorder, so they keep working.

## DowserAutoMover and the vault's roll (PriceGuard)

Both run the mover's internals with two extra checks.

- **Every pool hop lands within the bound of that pool's TWAP.** Selling may not get less than TWAP × (1 − d). Buying may not pay more than TWAP × (1 + d). A push in the same transaction reverts `PriceOff`; tested on both sides.
- **The move must use what it trades.** After the mint, each new coin left over may be at most d of what the mint used. A coin only the old round holds must be sold to nothing. HYPE left may be at most d of what the sells raised (HYPE held before the move does not count). This stops a keeper that trades every leg inside the bound but sells coins for no reason or does not convert. Tested; reverts `TooMuchLeft`.
- **skipMask is always 0.** A keeper cannot leave a coin behind for the old round's remaining holders.
- **Who can call.** Only the keeper, because it already picks the rounds, and this keeps the timing out of the hands of whoever moves a pool. A dishonest keeper is still held to the bound on every hop. What it can take is at most about d on each traded leg, and only if it can also order trades around its own roll.
- **The bound must cover hook fees nobody can read.** Launch pool fees in slot0 say 0.1% to 0.6%. A round trip actually costs 2% to 10%. A large sale through a pool whose sell fee is about 5% fails a 500 bps bound: seen as a 5.03% shortfall on a 0.45 HYPE HERMES sale. A round that drops such a coin, with a large position in it, may not roll at 500 bps. The keeper then waits, or the round is redrawn.

## DowserVault

- **Funds only ever leave in two ways.** `withdraw` / `withdrawInKind` send the caller's pro rata share to an address the caller names. `roll` goes only to `lineage.next(current)`, price checked. Nothing else moves the position. `receive` takes HYPE only inside a lock and only from the pool manager, WHYPE or the zap.
- **Withdrawals never stop.** There is no pause, owner or keeper gate, and no recorder read. Tested after ten years with no keeper. The only time a withdrawal reverts is inside a roll (the lock).
- **One lock for everything.** Deposit, depositHype, withdraw, withdrawInKind and roll share the mover's transient lock. A coin that calls back into the vault during a roll, or during a withdrawal in kind, reverts `Reentrant`. Tested with an attack coin inside real composites.
- **Inflation by donation.** The vault prices as if 1000 virtual vault shares and 1 share-wei of the composite always sat in it. Tested: an attacker deposits 1 share-wei, then donates 9.99 composite shares. The victim's deposit of 4.99 shares loses 0.01%. The attacker loses about half its donation. The price of this defence: 1 vault share starts at 1/1000 of a composite share.
- **Gifts.** Composite shares sent straight to the vault raise everyone's share. Coins of the next recipe sent to the vault are used by the next roll's mint. Any other coin needs selling in the next roll's plan, or that roll fails the leftover rule: a nuisance, not a theft. HYPE cannot be sent except by force (selfdestruct); forced HYPE stays idle.
- **What a step leaves outside the composite is counted nowhere.** Vault shares price only the composite shares. A buy sends a margin over the pool price, and what it does not spend stays in the vault as loose HYPE; a sale that fetches more than the plan expected leaves a little WHYPE. A step that unwraps cash cannot also wrap it (the vault refuses a round trip of one coin), so what a buy leaves stays loose until the next step. The first planner unwrapped a full slot on every buy and never spent what was already loose, so it piled up on mainnet: 0.0046 HYPE after round 4, 0.0139 after round 5 and 0.0179 after round 6, 1.5% of the vault. The planner now spends the loose HYPE before it unwraps any cash, on every buy and every top up, and a sale wraps all of it into the next round. Fork drill from the live vault (`keeper/src/drill-loose.ts`): 148 bps of the vault outside the composite at the start, 36 and 34 bps after two buys in a row, 20 to 23 bps after each sale, never more than one step's leftover. A holder who withdraws between steps does not get their slice of what is outside the composite; it stays with those who remain. The site's value for a holder counts it, so that value can read up to that much above what a withdrawal pays.
- **Deposits racing a roll.** A deposit that lands after a roll pulls the new round's shares, which the depositor has not approved, so it reverts. `depositHype` names the composite it buys, and reverts if a roll landed first.
- **The keeper is trusted for liveness, and for the pools it trades through.** If it disappears, holders withdraw the current round's shares (or the coins) forever. They just stop being rolled. A stolen keeper key cannot withdraw, mint DOWSER or block an exit, but it can trade value away: `_checkSwaps` accepts any pool with no hook or a listed hook, so the key could make a pool of its own, and a sale into HYPE (`_isCashOut`) is held only to the keeper's own minimum. The next vault will accept only a coin's own launch pool.
