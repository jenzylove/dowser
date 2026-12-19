# Spike: one transaction move between two Montra composites

## Question

Can a holder go from Dowser round N to round N+1 in one transaction: redeem the old composite in kind, trade only the difference between the two recipes through Uniswap v4, mint the new composite, and get every leftover back, with the mover holding nothing at the end?

## Verdict

Yes. It runs on a fork of Elysium mainnet against the real CompositeFactory, real composites created through it, the real Uniswap v4 PoolManager and real Montra launch pools (dynamic fee hook `0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC`). No Montra contract is mocked.

## What was checked on chain before building

| Fact | How it was checked | Result |
| --- | --- | --- |
| `isComposite` lives on the factory, not the registry | `cast call` on both | Registry `0xF1E2…2aa7` reverts on `isComposite`; factory `0x8263…05ab` answers. The lineage checks the factory. |
| Registry keys | `get("compositeFactory")`, `get("compositeZap")`, `get("poolManager")` | Match the docs: factory `0x8263…05ab`, zap `0x8D92…0490`, pool manager `0xE2e1…23F1`. |
| Launch hooks Montra lists | `hooks()` on the registry | `[0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC]`. The mover only routes through hookless pools or hooks in this list. |
| Pool manager is stock Uniswap v4 | unlock, swap, sync, settle, take from a contract on the fork | Works as v4-core declares. |
| Launch pools take exact output swaps from any contract | exact output buys of UNSEEN, EACCAT and 12 other launches in the tests | Fill whole. |
| Composite `mint` / `redeem` / `previewMint` / `previewRedeem` / `permit` | called on composites created on the fork | Match the docs: in = ceil(B·s/S), out = floor(B·s/S), Inexact checks, OZ permit with the clone's domain. |

## What ran

Fork pinned at block `27998600`.

```
cd contracts
forge test -vv
```

The tests call `vm.createSelectFork(vm.rpcUrl("elysium"), 27998600)` themselves, so no flag is needed. `forge test --fork-url https://rpc.montramarkets.xyz` works the same.

Result: 24 passed, 0 failed (4 suites).

### Round A to round B, 4 assets each

A = WHYPE, KNTQ, MONTRA (quoted in KNTQ, two hops), UNSEEN (launch pool).
B = WHYPE, KNTQ, UNSEEN, EACCAT (launch pool). MONTRA dropped, EACCAT added.

Each composite was created through the factory with 0.05 HYPE of each coin bought on the fork. The holder bought 0.5 HYPE of each coin and minted A in kind.

| | |
| --- | --- |
| Swaps in the move | 5 (sell all MONTRA, sell UNSEEN excess, sell KNTQ excess, unwrap spare WHYPE, buy EACCAT exact output) |
| Gas of `move` | 1,141,435 |
| A shares in | 9.992698639313055621 |
| B shares out | 9.924389175958376529 |
| Kept coins | UNSEEN: sold exactly its excess (191.94 tokens), nothing bought. KNTQ: sold exactly its excess (1.035), nothing bought. WHYPE: no pool trade, unwrap only. Checked from the Transfer logs between the mover and the pool manager. |
| Mover after | zero of every token, zero HYPE, zero open approvals |

A and B shares are worth different amounts, so the share counts are not a loss figure.

### 16 assets each

A = 12 launch coins + WHYPE + KNTQ + USDC + wNVDAx. B = the same with wNVDAx dropped and kHYPE added.

| | |
| --- | --- |
| Swaps in the move | 17 (every kept coin trades only its small excess or shortfall, plus the drop and the add) |
| Gas of `move` | 3,797,668 |
| A shares in | 4.988134033980759704 |
| B shares out | 4.985698421659480036 |
| Mover after | zero of everything |

Gas is measured with `gasleft()` around the call on the fork, cold storage included. The real transaction adds the 21,000 base and calldata.

## How the swaps are computed (off chain)

The reference planner is `test/utils/ForkBase.sol` (`_plan` and `_bestTarget`). An app or keeper does the same with `eth_call`:

1. `got = old.previewRedeem(shares)`.
2. Pick a target T of new shares. `need = new.previewMint(T)`.
3. Sells first. Each coin only in the old recipe: sell all (`amount = type(uint256).max`, exact input, path reversed to HYPE). Each coin in both with `got > need`: sell exactly `got − need`. WHYPE: unwrap instead of a pool trade (empty path).
4. Then buys. Each new coin with `have < need`: exact output of `need − have` from HYPE along its route. WHYPE short: wrap.
5. Find the largest T for which `eth_call` of `move(from, shares, T, swaps, 0, deadline)` succeeds (doubling, then binary search to 0.05%). Send with `minNewShares` = that T less the slippage the holder accepts. A move mints the most whole shares its balances allow, so it never mints fewer than T when it lands at the quoted state.

Routes come from `GET https://api.montramarkets.xyz/api/composites/assets?search=<address>` (`route.hops`). The mover refuses hooks Montra's registry does not list, so the API's route is only a suggestion; the chain decides.

## Not built: `moveFor` (a keeper moving holders who opted in)

The idea: a holder opts in on chain with a max loss bound expressed in kind, and anyone can move them. It is not safe without a price feed, so it is not built.

- The only in kind bound across two different recipes is a share ratio: at least r new shares per old share. The fair r depends on the prices of every coin at the moment of the move, which the holder cannot know when they opt in.
- If r is set loose, whoever calls `moveFor` picks the routes and can sandwich or route through bad pools to take everything down to r, every round, from every opted in holder. The bound becomes the keeper's take.
- If r is set tight, the move fails whenever prices moved, which is most rounds for meme coins.
- Bounding in HYPE value needs an on chain price for every coin. Montra launch coins have only their own pool as a price, which the same caller can move inside the transaction.

So moves stay holder signed: the holder (or their app) quotes, signs `move` or `moveWithPermit` with their own `minNewShares`, and is the only one who can lose by a bad plan.

## Limits found

- Every currency a hop touches must be native HYPE, WHYPE or a coin of the old or new recipe. A coin quoted in something outside both recipes (for example EQANT through USDC on a Nest hook) cannot be routed. Montra launch coins sit in HYPE launch pools, one hop, so Dowser rounds of launch coins route fine.
- Only Uniswap v4 pools (tick spacing not zero). The zap's outside pools (Uniswap v3 shape) are not used.
- Composites with claim legs: the mover harvests before reading amounts, as mint does. Dowser rounds are created with `claimMask = 0`, and the tests use 0.
