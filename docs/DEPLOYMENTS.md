# Deployments

Elysium mainnet, chain 99901. Keeper and desk owner: `0x430923ad009a26d08366Fd9880c615C18e2D8bc8`.

## Live (22 Dec 2026)

| Contract | Address | Deploy transaction |
|---|---|---|
| DowserVault (DOWSER) | `0xd0a2114F6A382d2150eC343470f6C4588029dA90` | `0xcef6be947bf0bb529b56d1ebc312705978b97e7847096f397c00bfc58a6b5e06` |
| DowserDesk | `0x4aAd2aB6B28AA0160EF799ddADf7D28F23C1EAC2` | `0xc406578c920e5c011bfb013d438e87b2189e780237ab07ec51da829813015cf8` |
| DowserLineage (made by the desk) | `0xCd79E9bFD5BaFAF2e73b8C12F841713EDC9a3493` | same as the desk |
| DowserPriceRecorder | `0xc8466c84792542A1363fBdE264d0876e4c1D66a5` | `0x4afbbb68ff6f436d5880421818c587bc57809fb78f52732fe85f3d478b73d75e` |
| Round 1, cash only | `0xCf95Ac56A43F225320991D9318f30c5248f4b2b5` | open `0xfe1733bcf852ecd697ef9a40d8e1b959a1c593046643c50027782e8a444b639a` |

Settings: recorder needs 4 observations with gaps of at most 30 s; vault window 60 s; buys within 10% of that average.
`desk.setVault`: `0x6f8f266a8156473dfb009d7e6840c3d251b247b6544bc71de36816492207cf2e`. Script: `contracts/script/DeployDesk.s.sol`.

## First real moves

| What | Transaction |
|---|---|
| Keeper deposits 0.03 HYPE in kind | `0xbd6511bc42d76ad8fe58cf55fd36c4e085e36b48a9a75a63e0242334417e6f3a` |
| Trial buy: round 2 opened and rolled in one step | `0x21b8256263fd32ac5cc3c09cf092cc68a11c10769e4f734d9c0f5ffa55ebae92` |
| Trial sell: round 3 opened and rolled in one step | `0x995458b71363666d43b7438cfb1dbb9e02929c08f8d249bb52d864082e8ee1dd` |
| Deposit 0.005 HYPE through Montra's zap (the website path) | `0x0992836700065cec73531ae3c9b7b7895292aab6391c786c3148f9dfbdfe1c68` |

Keeper feed: https://dowser-keeper-production.up.railway.app/state.json (also `/rounds.json`, `/checks.json`).

## Retired (20 Dec 2026, first design)

DowserLineage `0x2f673f6E63618511EE5841Ca800820Bb46D6119E`, DowserMover `0xED2c1D273F6dD4041C930357593318C05B7368EA`,
DowserPriceRecorder `0xaf46611131D139aBCcBcA9E7c52210DfAF69D9aA` (30 minute window). Never held funds.

Keeper funding: 0.11 HYPE bridged from HyperEVM through the Elysium inbox `0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff`,
transaction `0x14d3b15e4e9cccb38e29f7fbc28900c51d7aec83a568238f5733299a1eddc6b2` on HyperEVM.

Exit drill, 22 Dec 2026: every share taken out of the vault in one transaction with no keeper involved,
transaction `0xbbfa98afb6663109317086099e2d53deca93c02ebb18a6101b165c178efe805b`.

Vault funding, 23 Dec 2026: 1.32 HYPE bridged from HyperEVM through the same inbox, then 1.156 HYPE put into the vault
through the site's own deposit path, transaction `0x2d2c35533247f4108aca2424be4ea8c657e4b5d527063920f78dff2c3eca7682`.

Live trading, 24 Dec 2026: the bot was switched from watch mode to trading the vault. New composites are named Dowser, with tickers DWSR4 onward.

Rest lane, 24 Dec 2026 07:18 UTC: the bot was started with `RESERVE=1`. It recorded the Bedrock pool for 75 s, then opened round 4 and rolled the vault into it in one transaction.

| What | Value |
|---|---|
| Composite, round 4 (Dowser, DWSR4) | `0x160505eDFe52ca956190Ab853b85A1bb8F96dDa3` |
| Holds | 60.32% WHYPE, 39.68% BEDROCK (`0x78688be7F30A2c57614eA3ac62ad48bCc8C69806`) |
| Rest transaction | `0x4d293edd43b6925bb531879315a7a5bfc0e60d11b01e924331798dea394471c8` |
| Moved | 0.4579 HYPE into 3.141 Bedrock |
| Vault value before and after | 1.1562 and 1.1558 HYPE |

Those values price Bedrock at its pool. At that moment the pool stood about 0.5% above what a Bedrock share holds (0.14567 against 0.14491 HYPE on Montra's API), so at redemption value the step cost about 0.2% of the vault, not 0.03%. The desk buys through pools only; it cannot mint Bedrock in kind.

The drill that proved this path on a fork first is in [spikes/reserve.md](spikes/reserve.md).

Four basket rest, 24 Dec 2026 11:08 UTC: the bot was started with `RESERVE=1 SPREAD=1`. It recorded the four pools for 75 s, then opened round 5 and rolled the vault into it in one transaction.

| What | Value |
|---|---|
| Composite, round 5 (Dowser, DWSR5) | `0x512323F073E68F27888D1EdB05337BE8a63b2E07` |
| Holds | 60.15% WHYPE, 10.09% BEDROCK, 9.92% ELON (`0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4`), 9.92% MEGACAP (`0xc76051ec06d24f434d8cca2929c90af32fee3a66`), 9.92% COMPUTE (`0x78dcc3cd151357faf207bdc126bef46ef5d01df1`) |
| Transaction | `0xdb27803ef670572b4526dfe3391c12e74ef3158fee57e2fe81246262fab3710d` |
| Moved | Sold Bedrock for 0.3356 HYPE or more, bought 0.1151 HYPE each of Elon, Megacap and Compute |
| Vault value before and after | 1.1558 and 1.1529 HYPE |

The drill that proved this path on a fork first is `keeper/src/drill-spread.ts`; the choice of rule is in [spikes/rotation.md](spikes/rotation.md).
