# Spike: can we see who bought a coin in its first minutes?

**Question:** does Montra's API give every trade back to a coin's first second, with the real buyer wallet?

**Run (19 Dec 2026, about 21:30 UTC):** paged `GET /api/tokens/{address}/trades?limit=100&before={tradeId}` for EQTR (`0xbf9bbdcca34ff3edf640ced2d78cc1b02b2382a9`) until it ran out. Checked the first buyers with `eth_getCode` on `rpc.montramarkets.xyz`.

**Output:**

- 11,304 trades, 114 calls, 87 seconds. The full history to launch, no gaps.

- `before` takes a trade id.

- `trader` is the buyer wallet: in the first 500 trades it equals `sender` 478 times. The exception is the creator's first buy at second 0, where `trader` is the pool manager and `sender` is the creator.

- First 15 buyers: 14 plain wallets, 1 contract.

- The creator's first buy at second 0 was 40.8 HYPE. Next came buyers of about 5 HYPE each at seconds 3 and 4.

- 179 of the first 200 buys share a block with another buy. Elysium blocks are short, so sharing a block alone means little.

**Verdict:** pass. Finders and snipers can be scored from this data. Bundles need each wallet's funding source, not same-block buys alone. That's the next spike, run on the replay set.
