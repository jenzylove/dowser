// Fork drill for the move to the vault that makes Bedrock in kind. On a local copy of Elysium, as the keeper:
// take everything out of the first vault as HYPE (the site's own three confirmations), put it into the new vault
// through the site's own deposit, then rest by rule: quote both ways into Bedrock and take the cheaper.
// Then a stranger deposits and leaves as HYPE. Nothing here touches the real chain.
//   anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
//   forge script script/DeployNext.s.sol --rpc-url http://127.0.0.1:8546 --broadcast --unlocked --sender <keeper>
//   RPC_URL=http://127.0.0.1:8546 VAULT=.. DESK=.. LINEAGE=.. OLD_VAULT=.. npx tsx keeper/src/drill2.ts
import { createPublicClient, createTestClient, createWalletClient, formatEther, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { coinOf, elysium, isCash, LIVE, poke, pub, quoteReserveMint, roundCount, sendStep, vaultHoldings, waitTx } from "./chain.ts";
import { hypeForTokens, isReserve, planRest, planRestMint, poolCostPerShare, poolId, RESERVE, type Coin } from "./plan.ts";
import { buyWithHype, takeOutAsHype } from "../../web/src/lib/buy.ts";

if (!/127\.0\.0\.1|localhost/.test(process.env.RPC_URL ?? "")) throw new Error("the drill runs on a local fork only: set RPC_URL");
const KEEPER = "0x430923ad009a26d08366Fd9880c615C18e2D8bc8" as Address;
const OLD = process.env.OLD_VAULT as Address;
const test = createTestClient({ chain: elysium, mode: "anvil", transport: http() });
const fork = createPublicClient({ chain: elysium, transport: http() });
const w = createWalletClient({ account: KEEPER, chain: elysium, transport: http() }) as any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REST_ID = poolId(RESERVE.key);
const f = (x: bigint) => Number(formatEther(x)).toFixed(6);
const erc = parseAbi(["function balanceOf(address) view returns (uint256)", "function totalSupply() view returns (uint256)"]);

async function nav(label: string) {
  const v = await vaultHoldings();
  let total = v.native;
  const parts: string[] = [`idle ${f(v.native)}`];
  for (const h of v.holdings) {
    if (isCash(h.asset)) {
      total += h.amount;
      parts.push(`cash ${f(h.amount)}`);
    } else {
      const val = hypeForTokens(await coinOf(RESERVE.key, REST_ID), h.amount);
      total += val;
      parts.push(`BEDROCK ${f(h.amount)} = ${f(val)} HYPE`);
    }
  }
  console.log(`[${label}] round ${await roundCount()} ${v.round} | ${parts.join(" | ")} | NAV ${f(total)}`);
  return total;
}

await test.mine({ blocks: 1 });
console.log("chain", await pub.getChainId(), "block", await pub.getBlockNumber(), "new vault", LIVE.vault);

// 1. everything out of the first vault as HYPE, the site's own path. The site's code reads the first vault.
const mine = await fork.readContract({ address: OLD, abi: erc, functionName: "balanceOf", args: [KEEPER] });
const h0 = await fork.getBalance({ address: KEEPER });
await takeOutAsHype(w, fork as any, KEEPER, mine, (n) => console.log("  take out: confirmation", n, "of 3"));
const h1 = await fork.getBalance({ address: KEEPER });
console.log("1 took out as HYPE:", f(h1 - h0), "(gas included)");

// 2. into the new vault through the site's own deposit
const put = ((h1 - h0) * 995n) / 1000n;
await waitTx(await buyWithHype(w, fork as any, KEEPER, put, LIVE.vault));
const n0 = await nav("in the new vault, cash");

// 3. rest by rule: record the reserve's pool, quote both ways, take the cheaper
for (let i = 0; i < 8; i++) {
  await waitTx(await poke(w, [REST_ID]));
  await sleep(10_000);
}
const v = await vaultHoldings();
const c: Coin = await coinOf(RESERVE.key, REST_ID);
const coins = new Map([[RESERVE.asset.toLowerCase(), c]]);
const round = (await roundCount()) + 1;
const poolPer = poolCostPerShare(c);
const q = await quoteReserveMint(KEEPER);
console.log("3 one Bedrock share costs", f(poolPer), "in its pool and", f(q.perShare), "made through the zap");
const supply0 = await fork.readContract({ address: RESERVE.asset, abi: erc, functionName: "totalSupply" });
const plan =
  q.perShare <= poolPer
    ? planRestMint({ round, holdings: v.holdings, coins, vault: LIVE.vault, parts: q.parts, partCost: q.partCost, deadline: BigInt(Math.floor(Date.now() / 1000) + 600) })
    : planRest({ round, holdings: v.holdings, coins });
const r = await sendStep(w, plan);
const rc = await waitTx(r.hash);
const supply1 = await fork.readContract({ address: RESERVE.asset, abi: erc, functionName: "totalSupply" });
const n1 = await nav("after rest");
console.log("  how:", plan.nest ? "made" : "bought", "| spend", f(plan.spend), "| shares", f(plan.tokensOut), "| gas", rc.gasUsed);
console.log("  Bedrock's own supply grew by", f(supply1 - supply0), "| HYPE per share paid", f(((plan.spend - (await pub.getBalance({ address: LIVE.vault }))) * 10n ** 18n) / plan.tokensOut));
console.log("  cost of the step, bps of NAV:", Number(((n0 - n1) * 100000n) / n0) / 10);

// 4. a stranger deposits into the new vault and takes out as HYPE
const BOB = "0x00000000000000000000000000000000000b0b01" as Address;
await test.setBalance({ address: BOB, value: parseEther("2") });
const bob = createWalletClient({ account: BOB, chain: elysium, transport: http() }) as any;
const b0 = await fork.getBalance({ address: BOB });
await waitTx(await buyWithHype(bob, fork as any, BOB, parseEther("0.5"), LIVE.vault));
const b1 = await fork.getBalance({ address: BOB });
const bal = await fork.readContract({ address: LIVE.vault, abi: erc, functionName: "balanceOf", args: [BOB] });
console.log("4 stranger put in", f(b0 - b1), "HYPE, holds DOWSER", f(bal));
await nav("end");
