# Threat model: DowserLineage and DowserMover

## What is protected

The holder's assets during a move. The mover has no owner, no storage and no fee, and holds nothing between transactions. The lineage has one power: the keeper can append a composite.

## Trust

| Party | Trusted for | Not trusted for |
| --- | --- | --- |
| Montra CompositeFactory (pinned in the lineage) | Saying which addresses are real composites | What their assets are |
| Uniswap v4 PoolManager (pinned) | Flash accounting, settlement | Prices |
| Montra registry `hooks()` | The list of hooks the mover will route through | Fair prices in those pools |
| Keeper | Choosing next round's composite | Nothing else; it cannot touch funds |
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
- A compromised keeper can append a bad composite. The holder still signs each move and sees the target composite before signing; funds cannot move without the holder's own call. The keeper cannot pull anyone's shares.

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
- Whether a round's coins are good. That is the keeper's and the holder's call.
- Pools on other venues (Uniswap v3 shape), which the mover does not route through.
