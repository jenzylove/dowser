# Dowser interfaces

The keeper writes these JSON files and the web app reads them. They are served from `web/public/data/` in development and from the keeper's publish target live. Every number comes from Montra's API, the chain or the engine. Nothing is typed by hand.

## `state.json` (the live view, rewritten every engine tick)

```json
{
  "generatedAt": 1797800000000,
  "chainId": 99901,
  "contracts": { "vault": "0x...", "lineage": "0x...", "recorder": "0x...", "factory": "0x8263E6DA770ee872c48A57E934Fc633f519205ab", "zap": "0x8D92c4691A737840C7555Fc00FbbB84df5190490" },
  "round": 7,
  "composite": "0x...",
  "nextCheckAt": 1797814400000,
  "basket": [
    {
      "address": "0x...", "symbol": "TAIL", "name": "Tail", "imageUrl": "https://...",
      "layer": "core" , "weight": 0.12, "enteredRound": 3, "enteredAt": 1797700000000,
      "reason": "In: 14 finders still hold, 212 new buyers in 6 hours.",
      "evidence": { "holders": 2270, "buyers6h": 212, "finders": 14, "snipersShare": 0.04, "bundleShare": 0.01, "top10Share": 0.31, "creatorSoldFrac": 0, "mcapHype": 812.4, "changeSinceEntry": 0.38 }
    }
  ],
  "watching": [ { "address": "0x...", "symbol": "NEWX", "reason": "Watching: 31 buyers in 6 hours, needs 40.", "evidence": { } } ],
  "vault": { "totalSupply": "0", "compositeHeld": "0", "navHype": 0, "holders": 0 },
  "stale": false
}
```

`layer` is `"core"` or `"rising"`. A coin in `watching` failed at least one gate or is waiting for the next round. Its `reason` says which.

## `rounds.json` (append only history)

```json
[
  {
    "round": 7, "at": 1797800000000, "composite": "0x...", "createTx": "0x...", "rollTx": "0x...",
    "added":   [ { "symbol": "HYPEC", "address": "0x...", "reason": "In: ..." } ],
    "dropped": [ { "symbol": "CATCUT", "address": "0x...", "reason": "Out: 4 finders sold in the last 6 hours." } ],
    "trimmed": [ { "symbol": "TAIL", "from": 0.24, "to": 0.2, "reason": "Trim: grew past its cap." } ],
    "turnover": 0.18, "navBeforeHype": 0, "navAfterHype": 0, "costHype": 0
  }
]
```

`rollTx` is null until the roll lands. A round whose roll waited on the price limit has `"waiting": true` and a reason.

## `proof.json` (replay results, from `replay/results/<runId>.json`)

Holds the replay's value paths for Dowser and each baseline, the run id, its parameters, its period, the train and test split, the missed runners, and the added coins that died. The `/proof` page renders it as is.

## Errors

The app never shows raw errors. When a file is missing or stale (older than two engine ticks), it says so in one plain sentence and shows the last good data with its time.
