# Research notes

What went wrong while the rule was being built, what changed because of it, and the one quiet week run after the sealed test.
These notes live here in the repo. The site shows the results.

## What went wrong on the way

### Our first sample held only winners

The first data pull took 4,333 coins from Montra's rankings, all of them well held. We threw it out and listed every launch from the chain instead.

### A counting bug made pump and dumps look like runners

Coins that spiked and died inside their first hour were counted as runners. A plan built on that lost money when run for real (0.864x). We fixed the label and wrote the test that catches it.

### Late entries lose

Every entry at 30 or 60 minutes lost money in week one, whatever the exit. Only the two minute entry kept an edge.

### Most of the paper gain is not reachable

Paper fills sell on the very trade that triggers the exit. A live bot cannot. That is why Dowser sells within seconds and checks sells against its own minimum instead of a slow average.

### We assumed the early trading fee was 99%

We measured it on 600 busy coins instead: about 1% from the first ten seconds on.

## Week four: a quiet market

15 to 22 Dec 2026. 6,833 launches, 102 with full trade history read, 5 trades, mean 0.983x, median 0.98x.

A quiet market, about a tenth of the launches. The rule, unchanged, made 5 trades and each went about flat, so the week cost the fees. Run once, on Dec 23 2026.

Written down before it was run, like the others. When no launch draws a crowd, the rule stays in cash.

## The full verdict on the sealed week

Passed. On the sealed week the rule made 1.097x per trade on paper, and 1.049x with a keeper that reacts within seconds. A keeper that waits 30 s keeps about 1%, which is noise. Most trades lose a little; a few runners carry the result.
