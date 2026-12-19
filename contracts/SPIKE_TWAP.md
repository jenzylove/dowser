# Spike: automatic moves with an on chain TWAP instead of a price feed

## Question

Can a holder opt in once, then let the keeper move them into every new Dowser round, with the price checked on chain by a TWAP that Dowser records itself from Montra's own Uniswap v4 pools, and no outside price feed?

## Verdict

The price part works, with limits. Opting in once does not, in this form.

1. **Price guard: works for the attack it is built for, with a 30 minute window and a bound of about 500 bps (more for pools whose hook fee is about 5%).** A one transaction push of a pool's price before a move reverts every time (`PriceOff`). A poke in the same block records the pushed tick, but that tick weighs nothing yet, so the TWAP does not move at all. Pools stay honest about their spot because they are deep enough: pushing EACCAT 6% cost 14 HYPE of capital.
2. **The TWAP itself can be moved, and cheaply in fees.** The recorder samples spot. An attacker can push the price, poke and push back in one transaction. The pushed tick then counts until the next honest poke, and the attacker never holds a position open to arbitrage. Measured on EACCAT: about 0.027 HYPE of fees per tick of 30 minute TWAP move, so about 8 HYPE to move it 3%. Moving the TWAP alone takes nothing from a holder. It only widens what an attacker can take if it can also put a trade right before the keeper's move (ordering control on the sequencer): from d to about d plus the TWAP move, on that pool's share of the move.
3. **Honest moves need a wide bound.** Montra launch pools charge far more than the `lpFee` in slot0 says: a round trip lost 2% on EACCAT and UNSEEN, and about 9.7% on PANTHEON and HERMES. The smallest bound the honest 4 asset plan passed was 150 bps. Meme coin drift against a 30 minute TWAP adds more (table below). A holder bound under the worst pool's fee plus drift makes the keeper's moves revert; a wide bound is what an attacker with ordering control can take.
4. **Opt in once is blocked by approvals, not by price.** A composite is a plain OpenZeppelin ERC-20 with permit. Every round is a new composite at an address nobody knows before it is created. So the auto mover needs a fresh approval or permit signature from the holder for every round's shares. That is one holder action per round, which is what opting in was meant to remove. Holding the shares in a Dowser vault fixes this, and is the better shape anyway: one vault token that the keeper moves as a whole each round, one trade for everyone instead of one per holder. A vault is custody, so it needs its own threat model.

So: safe enough to ship as a keeper convenience with a 30 minute window, a default bound of 500 bps (honest moves fit the p90 drift of most launch pools; the keeper retries when one does not), keeper only calls, and the leftover rule. It is not "set and forget": holders still sign once per round until the shares sit in a vault.

## What was built

| File | What |
| --- | --- |
| `src/DowserPriceRecorder.sol` | `poke(PoolKey[])` / `pokeIds(PoolId[])`, open to anyone. Reads slot0 through `StateLibrary.getSlot0` (extsload on the pool manager). One observation per pool per block in a ring of 4096, with a running sum of tick times seconds. A tick counts from when it was recorded until the next observation. `twapTick(poolId, window)` reverts with `NoObservations`, `NoCoverage` (history shorter than the window), `TooSparse` (fewer than N observations in the window) or `GapTooLarge` (more than G seconds between two observations, or since the last one). |
| `src/MoverCore.sol` | The mover's internals, now shared: the holder is a parameter, with a hook after every pool hop and one after the mint. Behaviour of `DowserMover` is unchanged and all of its earlier tests pass. |
| `src/DowserMover.sol` | Holder signed `move` / `moveWithPermit`, now a thin layer over `MoverCore`. |
| `src/DowserAutoMover.sol` | `optIn(maxDeviationBps 1..2000, maxPerMoveShares or 0)`, `optOut()`, `moveFor(holder, from, shares, minNewShares, swaps, deadline)`. |

### Rules `moveFor` adds

- **Keeper only.** The keeper already chooses the rounds. Letting anyone call would let whoever moves a pool also choose when a holder trades. It does not make a dishonest keeper safe; the per hop bound is what limits a bad keeper.
- **Every pool hop is checked against that pool's 30 minute TWAP.** For a multi hop path each pool is checked on its own. Exact input: what it pays out must be at least the TWAP quote times (1 − d). Exact output: what it charges must be at most the TWAP quote times (1 + d). Wrap and unwrap are exempt.
- **No skipping.** `skipMask` is forced to 0. Otherwise a keeper could leave a coin behind for the old round's remaining holders. A holder with a frozen coin moves themselves.
- **The move must use what it trades** (a rule the brief did not ask for, but which turned out to be needed). After the mint, each new coin left over may be at most d of what the mint used. A coin only in the old recipe must be sold to nothing. HYPE left may be at most d of what the sells raised. Without this, a keeper could trade every leg inside the bound and still sell kept coins needlessly, or hand the holder back loose coins instead of shares. Both are tested and refused (`TooMuchLeft`).
- **Cap.** `shares` above the holder's `maxPerMove` reverts `OverCap`.

## What ran

Fork of Elysium mainnet pinned at block 27998600. The pools are real Montra launch pools with hook `0x6b12…f8EC` and the plain v4 KNTQ pool. Composites are created through the real factory. Time is advanced with `vm.warp` and `vm.roll` at 6 blocks per second (Elysium runs at about 0.15 s per block, measured: 100,000 blocks in 14,751 s). The honest keeper pokes every 30 s. Recorder settings: N = 10, G = 120 s, window 1800 s.

```
cd contracts
forge test --match-contract DowserTwapTest -vv
python -I script/analysis/twap_lag.py 24 60      # history, needs cast on PATH
```

Full suite: 41 passed, 0 failed (5 suites). `DowserTwapTest` is 17 of them.

### (a) Reading real pools

The recorder's tick equals `getSlot0` for all four pools: KNTQ (hookless), MONTRA/KNTQ, UNSEEN and EACCAT (launch hook). With no trades for 31 minutes, the TWAP equals spot exactly.

| Pool | lpFee in slot0 |
| --- | --- |
| HYPE/KNTQ, hookless | 3000 (0.30%) |
| MONTRA/KNTQ, launch hook | 6000 |
| HYPE/UNSEEN, launch hook | 1000 |
| HYPE/EACCAT, launch hook | 1000 |

What a round trip actually costs is much more than these numbers (see (d)). The hook takes its own fee.

### (b) Honest moveFor

The plan is round A to round B: 4 assets, 5 swaps, found by the same planner as the holder signed mover. It passes once the holder's bound is at least **150 bps** (tried 10, 25, 50, 75, 100, then 150). It passes at 300 bps. New shares go to the holder, the mover is empty afterwards, and A is fully redeemed.

### (c) One transaction attack: push, poke, move, push back

- **Buy leg** (the holder buys EACCAT). The attacker buys EACCAT until spot moves 600 ticks: 14 HYPE, tick 123656 to 123055. It pokes in the same block. The TWAP is still exactly 123656. `moveFor` reverts `PriceOff`. Pushing back cost the attacker 0.277 HYPE.
- **Sell leg** (the holder sells UNSEEN excess). The attacker dumps 2,000,000 UNSEEN to move spot 600 ticks the other way and pokes. `moveFor` reverts `PriceOff`.

### (d) Manipulation held over time (EACCAT pool, 30 minute TWAP)

Pushing spot and holding it while an honest keeper pokes every 30 s:

| HYPE pushed | Spot move | TWAP move after 60 s | after 300 s | after 900 s | Round trip fees | Loss if arbitraged back |
| --- | --- | --- | --- | --- | --- | --- |
| 0.1 | 4 ticks | 1 | 1 | 2 | 0.0020 HYPE | 0.0010 HYPE |
| 0.25 | 11 | 1 | 2 | 6 | 0.0050 | 0.0026 |
| 0.5 | 22 | 1 | 4 | 11 | 0.0099 | 0.0055 |
| 1 | 44 | 1 | 7 | 22 | 0.0199 | 0.0121 |

The TWAP moves by spot move × time held ÷ 1800, as it should. A fork has no arbitrageurs, so "round trip fees" is what holding cost here. On mainnet, arbitrage closes a pushed price within blocks of 0.15 s. Each time it does, the attacker eats the "loss if arbitraged back" column again and has to push again.

**Sample attack** (the cheap one): push, poke and push back inside one block, with no open position:

| Pool | Spot move of one push | Manipulated samples | 30 min TWAP move | Total cost |
| --- | --- | --- | --- | --- |
| EACCAT, 1 HYPE pushes | 44 ticks | 1 | 1 tick | 0.020 HYPE |
| EACCAT | | 6 | 4 ticks | 0.119 HYPE |
| EACCAT | | 30 (15 min) | 22 ticks | 0.596 HYPE |
| PANTHEON, 0.1 HYPE pushes | 6 ticks | 30 | 4 ticks | 0.290 HYPE |
| HERMES, 0.1 HYPE pushes | 2 ticks | 30 | 2 ticks | 0.290 HYPE |
| UNSEEN, 0.1 HYPE pushes | 3 ticks | 30 | 2 ticks | 0.060 HYPE |

Cost per tick of 30 minute TWAP move, from these runs: EACCAT about 0.027 HYPE, UNSEEN about 0.03, PANTHEON about 0.07, HERMES about 0.15. Cost grows linearly with the move: on EACCAT, a 3% (300 tick) TWAP move is about 8 HYPE. The deeper the pool and the higher its hook fee, the dearer the attack.

### (e) Thin records

No observations: `NoObservations`. Three pokes against a 30 minute window: `NoCoverage`. 121 s of silence: `GapTooLarge`. Pokes every 100 s giving 9 observations in a 15 minute window when 10 are needed: `TooSparse`. `moveFor` refuses to trade on any of these.

### (f) Opt in and bounds

- **Opt in:** not opted in reverts `NotOptedIn`, and so does after `optOut`.
- **Caller:** a non-keeper caller reverts `NotKeeper`.
- **Bad inputs:** shares above the cap revert `OverCap`; a bound of 0 or above 2000 reverts `BadBound`.
- **Bound respected:** a 10 bps bound blocks the honest plan with `PriceOff`, so the bound is enforced as written.
- **Lazy keeper:** a plan aimed at half the shares reverts `TooMuchLeft`, and a plan that never sells the dropped coin reverts too.

### Gas

| Call | Gas |
| --- | --- |
| `poke` 16 pools (12 launch pools, 4 hookless), first ever | 865,063 |
| `poke` 16 pools, steady state | 638,534 |
| `poke` again in the same block (no-op) | 194,252 |
| `twapTick`, 30 min window, 61 observations | 183,991 |
| `moveFor`, 4 assets, 5 swaps (each hop reads its TWAP) | 2,015,227 |
| `move` (no price check), same plan, for comparison | 1,147,390 |

Steady poking every 30 s for 16 pools is about 2,880 pokes a day, roughly 1.8 billion gas a day. At the gas price the deploy dry run used (about 1 gwei), that is about 1.8 HYPE a day.

### How far spot drifts from its own 30 minute TWAP (history)

Read from mainnet history through `extsload` at past blocks (`script/analysis/twap_lag.py 24 60`): the last 24 hours up to block 28036070, spot sampled every 60 s, with the same step TWAP the recorder builds. The gap is |spot − 30 min TWAP| in ticks (1 tick is about 1 bp). An honest hop must fit the gap plus the pool's own fee inside d.

| Pool | p50 | p90 | p99 | max | Range over the day |
| --- | --- | --- | --- | --- | --- |
| MONTRA/KNTQ | 5 | 32 | 125 | 211 | 581 |
| EACCAT | 0 | 104 | 411 | 538 | 1995 |
| LiquidV | 46 | 284 | 605 | 822 | 2727 |
| LEASH | 39 | 246 | 752 | 1220 | 2855 |
| HERMES | 39 | 408 | 857 | 1198 | 3803 |
| PANTHEON | 88 | 523 | 1056 | 1380 | 4176 |
| UNSEEN | 113 | 440 | 1452 | 1960 | 5567 |
| EQTR | 119 | 494 | 1568 | 2705 | 5308 |

What this means for d:

- A 300 bps bound, after a hook fee of about 1% per side, leaves about 200 bps for drift. That covers the median minute on every pool, but not the p90 on most launch coins, so the keeper retries.
- A 500 bps bound covers the p90 of most of these pools.
- No sane bound covers the p99 of UNSEEN or EQTR: their spot sits 15% off the 30 minute average in the worst 1% of minutes.
- Pools with a 5% hook fee (PANTHEON, HERMES) need d near 1000 bps to pass at all.

## Remaining risks, in plain words

- **Ordering is the real attack.** The TWAP stops a price pushed in the same transaction. It does not stop someone who can put their own trade right before the keeper's move and another right after. That party can take up to the holder's bound on every leg, plus whatever they have moved the TWAP, at a fee cost of a few hundredths of a HYPE per tick. This is safe only if Elysium's sequencer does not let others order around the keeper's transactions (private mempool, first come first served) and the keeper sends through it. That is an assumption about Elysium. It was not tested here.
- **The bound has to cover hook fees nobody can read on chain.** slot0 shows 0.1% for pools whose round trip costs 2% to 10%. Holders who set a tight bound simply never get moved. Holders who set a loose one give that much room to an attacker with ordering.
- **Meme coins move faster than a 30 minute average.** In a fast run, spot leaves the TWAP by more than any sane bound, and moves revert until it calms down. That is safe (the holder stays in the old round) but it means automatic moves miss exactly the rounds where the coins are running.
- **Poking costs and can be spammed.** Anyone can poke. One observation per block at 0.15 s blocks means 4096 slots cover only about 10 minutes if someone pokes every block. The result is `NoCoverage` and moves stop (a denial of service, not theft). A minimum spacing between observations would stop that, but it lets whoever pokes first hold the slot. Neither choice is free.
- **The keeper is trusted for liveness.** If it stops poking, TWAPs go stale and `moveFor` stops. Holders can always move themselves with `DowserMover`.
- **Opt in once is not real yet.** Each round needs the holder's approval of that round's composite. A vault removes this, but it holds everyone's shares, so it needs its own design and threat model.
