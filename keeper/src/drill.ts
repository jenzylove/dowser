// Fork drill for the reserve lane: the keeper's own planner and sender, and the site's own deposit builder,
// against a local copy of Elysium. Rests 40% of cash in Bedrock, buys and sells a launch coin with the
// reserve carried, then a stranger deposits HYPE, leaves in kind, comes back and leaves as HYPE. Nothing here touches the real chain.
//   anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
//   RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill.ts [coin]
import { createPublicClient, createTestClient, createWalletClient, formatEther, getAddress, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { coinOf, elysium, isCash, LIVE, poke, pub, roundCount, sendStep, vaultHoldings, waitTx } from "./chain.ts";
import { hypeForTokens, isReserve, keyFor, launchKey, planBuy, planRest, planSell, poolId, RESERVE, WHYPE, type Coin, type Holding } from "./plan.ts";
import { planDeposit, takeOutAsHype } from "../../web/src/lib/buy.ts";

const KEEPER = "0x430923ad009a26d08366Fd9880c615C18e2D8bc8" as Address;
const COIN = getAddress(process.argv[2] ?? "0x6d1523348ad84210eE51d08676618fF5DD2B2819"); // UNSEEN
const test = createTestClient({ chain: elysium, mode: "anvil", transport: http() });
const w = createWalletClient({ account: KEEPER, chain: elysium, transport: http() }) as any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REST_ID = poolId(RESERVE.key);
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
      const c = await coinOf(k, poolId(k));
      const val = hypeForTokens(c, h.amount);
      total += val;
      parts.push(`${isReserve(h.asset) ? "BEDROCK" : "coin"} ${f(h.amount)} = ${f(val)} HYPE`);
    }
  }
  console.log(`[${label}] round ${await roundCount()} ${v.round} | ${parts.join(" | ")} | NAV ${f(total)}`);
  return total;
}

async function warm(ids: Hex[], n = 8) {
  for (let i = 0; i < n; i++) {
    await waitTx(await poke(w, ids));
    await sleep(10_000);
  }
}
async function coins(holdings: Holding[], extra?: Address): Promise<Map<string, Coin>> {
  const m = new Map<string, Coin>();
  for (const h of holdings) if (!isCash(h.asset)) m.set(h.asset.toLowerCase(), await coinOf(keyFor(h.asset), poolId(keyFor(h.asset))));
  if (extra) m.set(extra.toLowerCase(), await coinOf(keyFor(extra), poolId(keyFor(extra))));
  return m;
}

if (!/127\.0\.0\.1|localhost/.test(process.env.RPC_URL ?? "")) throw new Error("the drill runs on a local fork only: set RPC_URL");
await test.mine({ blocks: 1 }); // a local block first, so reads have a full block header
await test.setBalance({ address: KEEPER, value: parseEther("5") });
console.log("chain", await pub.getChainId(), "block", await pub.getBlockNumber());
const n0 = await nav("start");

// A. rest: 40% of cash into Bedrock
await warm([REST_ID]);
let v = await vaultHoldings();
const a = planRest({ round: (await roundCount()) + 1, holdings: v.holdings, coins: await coins(v.holdings, RESERVE.asset) });
let r = await sendStep(w, a);
let rc = await waitTx(r.hash);
console.log("A rest: spend", f(a.spend), "shares out", f(a.tokensOut), "gas", rc.gasUsed);
const n1 = await nav("after rest");
console.log("  cost of the step, bps of NAV:", Number(((n0 - n1) * 100000n) / n0) / 10);

// B. a launch buy with the reserve carried; first WITHOUT recording the reserve pool, to learn if it is needed
await warm([poolId(launchKey(COIN))]);
v = await vaultHoldings();
const b = planBuy({ round: (await roundCount()) + 1, holdings: v.holdings, token: COIN, coins: await coins(v.holdings, COIN), openPositions: 0 });
try {
  r = await sendStep(w, b);
} catch (e: any) {
  console.log("B without a fresh reserve record failed:", String(e.shortMessage ?? e.message).split("\n")[0]);
  await warm([poolId(launchKey(COIN)), REST_ID]);
  v = await vaultHoldings();
  const b2 = planBuy({ round: (await roundCount()) + 1, holdings: v.holdings, token: COIN, coins: await coins(v.holdings, COIN), openPositions: 0 });
  r = await sendStep(w, b2);
}
rc = await waitTx(r.hash);
console.log("B buy: gas", rc.gasUsed);
const n2 = await nav("after buy");

// C. sell it back, reserve carried
v = await vaultHoldings();
const hs = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
const c = planSell({ round: (await roundCount()) + 1, holdings: hs, token: COIN, coins: await coins(hs) });
r = await sendStep(w, c);
rc = await waitTx(r.hash);
console.log("C sell: gas", rc.gasUsed);
const n3 = await nav("after sell");
console.log("  buy and sell round trip, bps of NAV:", Number(((n1 - n3) * 100000n) / n1) / 10);

// D. a stranger deposits HYPE through the site's own builder, then leaves in kind
const BOB = "0x00000000000000000000000000000000000b0b01" as Address;
await test.setBalance({ address: BOB, value: parseEther("2") });
const fork = createPublicClient({ chain: elysium, transport: http() });
const bob = createWalletClient({ account: BOB, chain: elysium, transport: http() }) as any;
const VA = parseAbi([
  "struct ZapKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct Buy { address composite; uint256 shares; ZapKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }",
  "function depositHype(Buy b, uint256 minVaultOut, address to) payable returns (uint256 vaultOut)",
  "function balanceOf(address) view returns (uint256)",
  "function withdrawInKind(uint256 shares, address to, uint256 skipMask, uint256[] minOut) returns (uint256[])",
]);
const p = await planDeposit(fork as any, BOB, parseEther("0.5"));
const sim = await fork.simulateContract({ address: LIVE.vault, abi: VA, functionName: "depositHype", args: [p.buy as any, p.minOut, BOB], value: parseEther("0.5"), account: BOB });
await waitTx(await bob.writeContract(sim.request));
const bal = await fork.readContract({ address: LIVE.vault, abi: VA, functionName: "balanceOf", args: [BOB] });
const hypeLeft = await fork.getBalance({ address: BOB });
console.log("D deposit 0.5 HYPE: DOWSER", f(bal), "| HYPE used", f(parseEther("2") - hypeLeft));
await nav("after deposit");
v = await vaultHoldings();
const out = await fork.simulateContract({ address: LIVE.vault, abi: VA, functionName: "withdrawInKind", args: [bal, BOB, 0n, v.holdings.map(() => 0n)], account: BOB });
await waitTx(await bob.writeContract(out.request));
const erc = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const got = await Promise.all(v.holdings.map((h) => fork.readContract({ address: h.asset, abi: erc, functionName: "balanceOf", args: [BOB] })));
console.log("E exit in kind:", v.holdings.map((h, i) => `${isCash(h.asset) ? "WHYPE" : isReserve(h.asset) ? "BEDROCK" : "coin"} ${f(got[i])}`).join(" | "));
let back = 0n;
for (let i = 0; i < got.length; i++) back += isCash(v.holdings[i].asset) ? got[i] : hypeForTokens(await coinOf(keyFor(v.holdings[i].asset), poolId(keyFor(v.holdings[i].asset))), got[i]);
console.log("  stranger put in", f(parseEther("2") - hypeLeft), "and left with", f(back), "HYPE of value");

// F. the stranger comes back in, then takes out as HYPE through Montra's zap (the site's own code)
const p2 = await planDeposit(fork as any, BOB, parseEther("0.5"));
const sim2 = await fork.simulateContract({ address: LIVE.vault, abi: VA, functionName: "depositHype", args: [p2.buy as any, p2.minOut, BOB], value: parseEther("0.5"), account: BOB });
const h0 = await fork.getBalance({ address: BOB });
await waitTx(await bob.writeContract(sim2.request));
const bal2 = await fork.readContract({ address: LIVE.vault, abi: VA, functionName: "balanceOf", args: [BOB] });
const h1 = await fork.getBalance({ address: BOB });
await takeOutAsHype(bob, fork as any, BOB, bal2, (n) => console.log("  confirmation", n, "of 3"));
const h2 = await fork.getBalance({ address: BOB });
const left = await fork.readContract({ address: LIVE.vault, abi: VA, functionName: "balanceOf", args: [BOB] });
console.log("F take out as HYPE: put in", f(h0 - h1), "| HYPE back", f(h2 - h1), "| DOWSER left", f(left));
await nav("end");
