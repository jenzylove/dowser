// Fork drill for resting in all four of Montra's deep composites in equal parts: the keeper's own planner and
// sender, and the site's own deposit and take out, against a local copy of Elysium. From the live vault as it
// stands (cash and Bedrock): one step sells three quarters of the Bedrock and buys the other three; a stranger
// deposits HYPE and takes out as HYPE; a launch coin is bought and sold with all four carried; shares leave in
// kind. Nothing here touches the real chain.
//   anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
//   RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill-spread.ts [coin]
import { createPublicClient, createTestClient, createWalletClient, formatEther, getAddress, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { coinOf, elysium, isCash, LIVE, poke, pub, roundCount, sendStep, vaultHoldings, waitTx } from "./chain.ts";
import { hypeForTokens, keyFor, launchKey, planBuy, planSell, planSpread, poolId, RESERVES, reserveOf, spreadDue, WHYPE, type Coin, type Holding } from "./plan.ts";
import { buyWithHype, takeOutAsHype } from "../../web/src/lib/buy.ts";

if (!/127\.0\.0\.1|localhost/.test(process.env.RPC_URL ?? "")) throw new Error("the drill runs on a local fork only: set RPC_URL");
const KEEPER = "0x430923ad009a26d08366Fd9880c615C18e2D8bc8" as Address;
const COIN = getAddress(process.argv[2] ?? "0x6d1523348ad84210eE51d08676618fF5DD2B2819"); // UNSEEN
const test = createTestClient({ chain: elysium, mode: "anvil", transport: http() });
const fork = createPublicClient({ chain: elysium, transport: http() });
const w = createWalletClient({ account: KEEPER, chain: elysium, transport: http() }) as any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const f = (x: bigint) => Number(formatEther(x)).toFixed(6);
const IDS = RESERVES.map((r) => poolId(r.key));

async function coins(holdings: Holding[], extra?: Address): Promise<Map<string, Coin>> {
  const m = new Map<string, Coin>();
  for (const r of RESERVES) m.set(r.asset.toLowerCase(), await coinOf(r.key, poolId(r.key)));
  for (const h of holdings) if (!isCash(h.asset) && !m.has(h.asset.toLowerCase())) m.set(h.asset.toLowerCase(), await coinOf(keyFor(h.asset), poolId(keyFor(h.asset))));
  if (extra) m.set(extra.toLowerCase(), await coinOf(keyFor(extra), poolId(keyFor(extra))));
  return m;
}
async function nav(label: string) {
  const v = await vaultHoldings();
  let total = v.native;
  const parts: string[] = [`idle ${f(v.native)}`];
  for (const h of v.holdings) {
    if (isCash(h.asset)) {
      total += h.amount;
      parts.push(`cash ${f(h.amount)}`);
    } else {
      const k = keyFor(h.asset);
      const val = hypeForTokens(await coinOf(k, poolId(k)), h.amount);
      total += val;
      parts.push(`${reserveOf(h.asset)?.symbol ?? "coin"} ${f(val)}`);
    }
  }
  console.log(`[${label}] round ${await roundCount()} ${v.round} | ${parts.join(" | ")} | NAV ${f(total)}`);
  return total;
}
// Records every pool ten seconds apart on the fork's own clock, so a slow local chain cannot stretch the gaps.
async function warm(ids: Hex[], n = 8) {
  let t = (await pub.getBlock()).timestamp;
  for (let i = 0; i < n; i++) {
    t += 10n;
    await test.setNextBlockTimestamp({ timestamp: t });
    await waitTx(await poke(w, ids));
  }
}

await test.mine({ blocks: 1 });
await test.setBalance({ address: KEEPER, value: parseEther("5") });
console.log("chain", await pub.getChainId(), "block", await pub.getBlockNumber());
const n0 = await nav("start");

// A. one step: every basket to an equal share
await warm(IDS);
let v = await vaultHoldings();
let cs = await coins(v.holdings);
console.log("A why:", spreadDue(v.holdings, cs));
const a = planSpread({ round: (await roundCount()) + 1, holdings: v.holdings, coins: cs, idle: v.native });
let rc = await waitTx((await sendStep(w, a)).hash);
console.log("A spread: sold", a.sells.map((x) => `${x.symbol} for at least ${f(x.leastOut)}`).join(", ") || "nothing", "| bought", a.buys.map((b) => `${b.symbol} ${f(b.spend)}`).join(", "), "| gas", rc.gasUsed);
const n1 = await nav("after spread");
console.log("  cost of the step, bps of NAV at pool prices:", Number(((n0 - n1) * 100000n) / n0) / 10);
v = await vaultHoldings();
console.log("  work left:", spreadDue(v.holdings, await coins(v.holdings)));

// B. a stranger deposits HYPE through the site's own builder (five parts), then takes out as HYPE
const BOB = "0x00000000000000000000000000000000000b0b01" as Address;
await test.setBalance({ address: BOB, value: parseEther("2") });
const bob = createWalletClient({ account: BOB, chain: elysium, transport: http() }) as any;
const erc = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const b0 = await fork.getBalance({ address: BOB });
await waitTx(await buyWithHype(bob, fork as any, BOB, parseEther("0.5")));
const b1 = await fork.getBalance({ address: BOB });
const bal = await fork.readContract({ address: LIVE.vault, abi: erc, functionName: "balanceOf", args: [BOB] });
console.log("B stranger put in", f(b0 - b1), "HYPE, holds DOWSER", f(bal));
await takeOutAsHype(bob, fork as any, BOB, bal, (n) => console.log("  take out: confirmation", n, "of 3"));
const b2 = await fork.getBalance({ address: BOB });
console.log("B stranger took out as HYPE:", f(b2 - b1), "| lost on the round trip", f(b0 - b2));
await nav("after the stranger");

// C. a launch coin bought and sold with all four baskets carried
await warm([poolId(launchKey(COIN)), ...IDS]);
v = await vaultHoldings();
const buy = planBuy({ round: (await roundCount()) + 1, holdings: v.holdings, token: COIN, coins: await coins(v.holdings, COIN), openPositions: 0 });
rc = await waitTx((await sendStep(w, buy)).hash);
console.log("C buy: spend", f(buy.spend), "gas", rc.gasUsed);
await nav("after buy");
v = await vaultHoldings();
const hs = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
if (!hs.some((h) => isCash(h.asset))) hs.push({ asset: WHYPE, amount: v.native });
const sell = planSell({ round: (await roundCount()) + 1, holdings: hs, token: COIN, coins: await coins(hs) });
rc = await waitTx((await sendStep(w, sell)).hash);
console.log("C sell: gas", rc.gasUsed);
await nav("after sell");

// D. a tenth of the keeper's shares leave in kind
const VA = parseAbi(["function balanceOf(address) view returns (uint256)", "function withdrawInKind(uint256 shares, address to, uint256 skipMask, uint256[] minOut) returns (uint256[])"]);
const mine = await pub.readContract({ address: LIVE.vault, abi: VA, functionName: "balanceOf", args: [KEEPER] });
v = await vaultHoldings();
const sim = await pub.simulateContract({ address: LIVE.vault, abi: VA, functionName: "withdrawInKind", args: [mine / 10n, KEEPER, 0n, v.holdings.map(() => 0n)], account: KEEPER });
await waitTx(await w.writeContract(sim.request));
console.log("D a tenth of the keeper's shares left in kind:", v.holdings.length, "parts");
await nav("end");
