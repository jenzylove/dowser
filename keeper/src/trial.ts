// One real round trip on Elysium through the live desk and vault, small: deposit, record a coin's price for
// a minute, buy it with one slot, sell it back. Proves the planner against the deployed contracts.
//   KEEPER_PRIVATE_KEY=... npx tsx keeper/src/trial.ts <hype to deposit> <coin address>
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatEther, getAddress, parseEther, type Hex } from "viem";
import { ABI, coinOf, elysium, isCash, LIVE, poke, pub, roundCount, sendStep, vaultHoldings, waitTx, wallet } from "./chain.ts";
import { launchKey, planBuy, planSell, poolId, WHYPE } from "./plan.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "out", "events.jsonl");
const log = (kind: string, d: object) => {
  const e = JSON.stringify({ t: Date.now(), kind, ...d }, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  appendFileSync(OUT, e + "\n");
  console.log(e);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const W = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;
const C = [
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ type: "uint256" }, { type: "address" }, { type: "uint256[]" }], outputs: [{ type: "uint256[]" }] },
  { type: "function", name: "previewMint", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256[]" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

const w = wallet(process.env.KEEPER_PRIVATE_KEY as Hex);
const me = w.account!.address;
const amount = parseEther(process.argv[2] ?? "0.03");
const coin = getAddress(process.argv[3]);
const send = async (p: any) => waitTx(await w.writeContract(p));

// 1. deposit in kind into the cash only round (skipped with 0)
const v0 = await vaultHoldings();
if (v0.holdings.length !== 1 || !isCash(v0.holdings[0].asset)) throw new Error("trial wants a cash only round");
if (amount > 0n) {
  const supply = await pub.readContract({ address: v0.round, abi: C, functionName: "totalSupply" });
  const [bal] = await pub.readContract({ address: v0.round, abi: C, functionName: "previewMint", args: [10n ** 18n] });
  const shares = (amount * 10n ** 18n) / bal;
  const [need] = await pub.readContract({ address: v0.round, abi: C, functionName: "previewMint", args: [shares] });
  await send({ address: WHYPE, abi: W, functionName: "deposit", value: need, chain: elysium, account: w.account! });
  await send({ address: WHYPE, abi: W, functionName: "approve", args: [v0.round, need], chain: elysium, account: w.account! });
  await send({ address: v0.round, abi: C, functionName: "mint", args: [shares, me, [need]], chain: elysium, account: w.account! });
  await send({ address: v0.round, abi: C, functionName: "approve", args: [LIVE.vault, shares], chain: elysium, account: w.account! });
  const dep = await w.writeContract({ address: LIVE.vault, abi: ABI.vault, functionName: "deposit", args: [shares, me], chain: elysium, account: w.account! });
  await waitTx(dep);
  log("trial deposit", { hype: formatEther(need), supplyBefore: supply, tx: dep });
}

// 2. record the coin's pool for 70 s
const key = launchKey(coin);
const id = poolId(key);
for (let i = 0; i < 8; i++) {
  await waitTx(await poke(w, [id]));
  await sleep(10_000);
}

// 3. buy one slot
let v = await vaultHoldings();
let coins = new Map([[coin.toLowerCase(), await coinOf(key, id)]]);
const buy = planBuy({ round: (await roundCount()) + 1, holdings: v.holdings, token: coin, coins, openPositions: 0 });
const b = await sendStep(w, buy);
await waitTx(b.hash);
log("trial buy", { coin, spend: formatEther(buy.spend), tokens: buy.tokensOut, shares: b.newShares, tx: b.hash });

// 4. sell it back
await sleep(5000);
v = await vaultHoldings();
const holdings = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
coins = new Map([[coin.toLowerCase(), await coinOf(key, id)]]);
const sell = planSell({ round: (await roundCount()) + 1, holdings, token: coin, coins });
const s = await sendStep(w, sell);
await waitTx(s.hash);
const end = await vaultHoldings();
log("trial sell", { coin, leastOut: formatEther(sell.leastOut), spot: formatEther(sell.spotOut), cashAfter: formatEther(end.holdings[0].amount), tx: s.hash });
