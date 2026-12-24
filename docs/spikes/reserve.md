# Reserve drill: resting money in Bedrock

Date: 24 Dec 2026. Run on a local fork of Elysium mainnet at block 30,410,709, against the live vault, desk, recorder and Montra's own factory, zap and pools.

## Question

Can the live vault hold part of its resting money in Bedrock, Montra's own basket, so that every state is a composite of a composite, with no contract change? And does everything else still work with Bedrock in the basket: a launch buy, a sale, a stranger's deposit, an exit in kind and an exit as plain HYPE?

## What was run

`keeper/src/drill.ts`, which uses the bot's own planner and sender (`planRest`, `planBuy`, `planSell`, `sendStep`) and the site's own deposit builder (`web/src/lib/buy.ts`). Nothing in it is a stand in.

```
anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill.ts
```

The drill refuses to run unless `RPC_URL` points at a local fork.

## Output

| Step | What happened | Result |
|---|---|---|
| Start | Vault holds 1.1562 HYPE, all cash, in DWSR3 | |
| A. Rest | 0.4625 HYPE of cash buys 3.141 Bedrock shares in Bedrock's HYPE pool. Vault moves into DWSR4 (Bedrock and cash) | Value 1.15583. The step cost 3.1 bps at pool prices (the pool can stand above what a Bedrock share holds; see DEPLOYMENTS for the live figure) |
| B. Launch buy | One slot of cash buys a launch coin. Bedrock is carried whole into DWSR5 | Bedrock before and after: 3.140963 |
| C. Sale | The coin is sold back to cash. Bedrock is carried whole into DWSR6 | Bedrock before and after: 3.140963 |
| D. Deposit | A stranger sends 0.5 HYPE through the site's builder. The zap buys the Bedrock leg in its pool | 0.471 HYPE used, the rest came back, 474,067 DOWSER minted |
| E. Exit | The stranger takes out in kind | 0.2831 WHYPE and 1.283 Bedrock shares, worth 0.4701 HYPE against 0.4710 put in |
| F. Exit as HYPE | The stranger comes back in, then takes out as HYPE with the site's own code: shares out of the vault, then Montra's `zapOut` | 0.4709 HYPE in, 0.4691 HYPE back, no DOWSER left |

Gas: 0.96M for the rest step, 1.21M for the buy, 1.03M for the sale.

The whole bot loop was also run against a fresh fork with the reserve switched on: it recorded Bedrock's pool for 75 seconds, then made the rest step by itself and logged the new composite.

## Verdict

It works with no contract change. A launch buy needs no fresh price record for Bedrock, only for the coin being bought. A stranger's full trip in and out in kind costs about 0.18%, which is Bedrock's 0.3% pool fee on the 40% that rests there. Out as HYPE costs about 0.38%, the same fee paid both ways. The same exit on today's all cash vault returned 0.4697 HYPE for 0.4703 put in.

## How it runs

- `RESERVE=1` on the bot turns the lane on. It ships switched off.
- The bot tops the reserve up to 40% of resting money (cash plus Bedrock), and only while nothing is held and no launch is being recorded.
- Launch buys spend cash only, exactly as tested, and stay ahead of the reserve in the queue.
- Planner tests: `keeper/test/keeper.test.ts` ("rest" cases).
