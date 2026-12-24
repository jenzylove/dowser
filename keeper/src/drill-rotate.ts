// Fork drill for the rotation: the keeper's own planner and sender against a local copy of Elysium.
// From the live vault as it stands (cash and Bedrock), it leaves Bedrock for cash, then rests in another of
// Montra's composites, and finally every share leaves in kind. Nothing here touches the real chain.
//   anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
//   RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill-rotate.ts [ELON|MEGACAP|COMPUTE]
import { createWalletClient, formatEther, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { coinOf, elysium, isCash, LIVE, poke, pub, roundCount, sendStep, vaultHoldings, waitTx } from "./chain.ts";
import { hypeForTokens, isReserve, keyFor, planRest, planSell, poolId, RESERVES, reserveOf, WHYPE, type Coin, type Holding } from "./plan.ts";
import { createTestClient } from "viem";

const KEEPER = "0x430923ad009a26d08366Fd9880c615C18e2D8bc8" as Address;
const TO = RESERVES.find((r) => r.symbol === (process.argv[2] ?? "COMPUTE"))!;
const test = createTestClient({ chain: elysium, mode: "anvil", transport: http() });
const w = createWalletClient({ account: KEEPER, chain: elysium, transport: http() }) as any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const f = (x: bigint) => Number(formatEther(x)).toFixed(6);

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
      parts.push(`${reserveOf(h.asset)?.symbol ?? "coin"} ${f(h.amount)} = ${f(val)} HYPE`);
    }
  }
  console.log(`[${label}] round ${await roundCount()} ${v.round} | ${parts.join(" | ")} | NAV ${f(total)}`);
  return total;
}
async function coins(holdings: Holding[], extra?: Address): Promise<Map<string, Coin>> {
  const m = new Map<string, Coin>();
  for (const h of holdings) if (!isCash(h.asset)) m.set(h.asset.toLowerCase(), await coinOf(keyFor(h.asset), poolId(keyFor(h.asset))));
  if (extra) m.set(extra.toLowerCase(), await coinOf(keyFor(extra), poolId(keyFor(extra))));
  return m;
}
async function warm(ids: Hex[], n = 8) {
  for (let i = 0; i < n; i++) {
    await waitTx(await poke(w, ids));
    await sleep(10_000);
  }
}

if (!/127\.0\.0\.1|localhost/.test(process.env.RPC_URL ?? "")) throw new Error("the drill runs on a local fork only: set RPC_URL");
await test.mine({ blocks: 1 });
await test.setBalance({ address: KEEPER, value: parseEther("5") });
console.log("chain", await pub.getChainId(), "block", await pub.getBlockNumber(), "rotating into", TO.name);
const n0 = await nav("start");

// A. leave the reserve held now, the whole of it, held to 98% of spot
let v = await vaultHoldings();
const from = v.holdings.find((h) => isReserve(h.asset) && h.amount > 0n);
if (!from) throw new Error("the vault holds no reserve to leave");
const hs = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
if (!hs.some((h) => isCash(h.asset))) hs.push({ asset: WHYPE, amount: v.native });
const a = planSell({ round: (await roundCount()) + 1, holdings: hs, token: from.asset, coins: await coins(hs), floorBps: 9800, expectBps: 9950 });
let rc = await waitTx((await sendStep(w, a)).hash);
console.log("A leave", reserveOf(from.asset)!.symbol, "least out", f(a.leastOut), "gas", rc.gasUsed);
const n1 = await nav("after leave");

// B. rest in the new composite, after recording its pool
await warm([poolId(TO.key)]);
v = await vaultHoldings();
const b = planRest({ round: (await roundCount()) + 1, holdings: v.holdings, coins: await coins(v.holdings, TO.asset), reserve: TO });
rc = await waitTx((await sendStep(w, b)).hash);
console.log("B rest in", TO.symbol, "spend", f(b.spend), "gas", rc.gasUsed);
const n2 = await nav("after rest");
console.log("  cost of the whole move, bps of NAV at pool prices:", Number(((n0 - n2) * 100000n) / n0) / 10, "| leave alone:", Number(((n0 - n1) * 100000n) / n0) / 10);

// C. the keeper's own shares leave in kind: the new composite is a normal holding
const VA = parseAbi(["function balanceOf(address) view returns (uint256)", "function withdrawInKind(uint256 shares, address to, uint256 skipMask, uint256[] minOut) returns (uint256[])"]);
const mine = await pub.readContract({ address: LIVE.vault, abi: VA, functionName: "balanceOf", args: [KEEPER] });
if (mine > 0n) {
  v = await vaultHoldings();
  const sim = await pub.simulateContract({ address: LIVE.vault, abi: VA, functionName: "withdrawInKind", args: [mine / 10n, KEEPER, 0n, v.holdings.map(() => 0n)], account: KEEPER });
  await waitTx(await w.writeContract(sim.request));
  console.log("C a tenth of the keeper's shares left in kind");
}
await nav("end");
