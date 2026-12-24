// Fork drill for loose HYPE: what a step leaves in the vault outside the composite. Vault shares price only the
// composite, so loose HYPE is money a withdrawal does not pay until a later step uses it. From the live vault
// as it stands: two launch buys in a row and a top up of the baskets, each spending the loose HYPE before it
// unwraps any cash, then every coin sold. After each step it prints what sits outside the composite. Nothing here touches the real chain.
//   anvil --fork-url https://rpc.montramarkets.xyz --auto-impersonate --port 8546 --chain-id 99901
//   RPC_URL=http://127.0.0.1:8546 npx tsx keeper/src/drill-loose.ts [coin] [coin]
import { createTestClient, createWalletClient, formatEther, getAddress, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { coinOf, elysium, isCash, LIVE, poke, pub, roundCount, sendStep, vaultHoldings, waitTx } from "./chain.ts";
import { hypeForTokens, keyFor, launchKey, planBuy, planSell, planSpread, poolId, RESERVES, reserveOf, spreadDue, WHYPE, type Coin, type Holding } from "./plan.ts";

if (!/127\.0\.0\.1|localhost/.test(process.env.RPC_URL ?? "")) throw new Error("the drill runs on a local fork only: set RPC_URL");
const KEEPER = "0x430923ad009a26d08366Fd9880c615C18e2D8bc8" as Address;
const NEW = (process.argv.slice(2).length ? process.argv.slice(2) : ["0x6d1523348ad84210eE51d08676618fF5DD2B2819", "0x94b72343818f1e7d8dd1c49b3655471d5e4aa1c7"]).map((a) => getAddress(a)); // UNSEEN, AECO
const test = createTestClient({ chain: elysium, mode: "anvil", transport: http() });
const w = createWalletClient({ account: KEEPER, chain: elysium, transport: http() }) as any;
const f = (x: bigint) => Number(formatEther(x)).toFixed(6);
const ERC = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const COMPOSITE = parseAbi(["function assets() view returns (address[])", "function previewRedeem(uint256) view returns (uint256[])"]);
const IDS = RESERVES.map((r) => poolId(r.key));
const lc = (a: string) => a.toLowerCase();

async function coins(holdings: Holding[], extra?: Address): Promise<Map<string, Coin>> {
  const m = new Map<string, Coin>();
  for (const r of RESERVES) m.set(lc(r.asset), await coinOf(r.key, poolId(r.key)));
  for (const h of holdings) if (!isCash(h.asset) && !m.has(lc(h.asset))) m.set(lc(h.asset), await coinOf(keyFor(h.asset), poolId(keyFor(h.asset))));
  if (extra) m.set(lc(extra), await coinOf(keyFor(extra), poolId(keyFor(extra))));
  return m;
}
const worth = async (asset: Address, amount: bigint) => (isCash(asset) ? amount : amount === 0n ? 0n : hypeForTokens(await coinOf(keyFor(asset), poolId(keyFor(asset))), amount));

/** What the composite holds for the vault, and what sits in the vault outside it, at pool prices. */
async function look(label: string) {
  const round = (await pub.readContract({ address: LIVE.vault, abi: parseAbi(["function current() view returns (address)"]), functionName: "current" })) as Address;
  const shares = (await pub.readContract({ address: LIVE.vault, abi: parseAbi(["function held() view returns (uint256)"]), functionName: "held" })) as bigint;
  const assets = (await pub.readContract({ address: round, abi: COMPOSITE, functionName: "assets" })) as Address[];
  const inside = (await pub.readContract({ address: round, abi: COMPOSITE, functionName: "previewRedeem", args: [shares] })) as bigint[];
  const native = await pub.getBalance({ address: LIVE.vault });
  let inComposite = 0n;
  let looseCoins = 0n;
  for (let i = 0; i < assets.length; i++) {
    inComposite += await worth(assets[i], inside[i]);
    looseCoins += await worth(assets[i], (await pub.readContract({ address: assets[i], abi: ERC, functionName: "balanceOf", args: [LIVE.vault] })) as bigint);
  }
  const loose = native + looseCoins;
  const bps = Number((loose * 100000n) / (inComposite + loose)) / 10;
  console.log(`[${label}] round ${await roundCount()} | in the composite ${f(inComposite)} | loose HYPE ${f(native)} | loose coins ${f(looseCoins)} | outside the composite ${bps} bps of the vault`);
  return { native, loose, inComposite };
}
// Records every pool ten seconds apart on the fork's own clock.
async function warm(ids: Hex[], n = 8) {
  let t = (await pub.getBlock()).timestamp;
  for (let i = 0; i < n; i++) {
    t += 10n;
    await test.setNextBlockTimestamp({ timestamp: t });
    await waitTx(await poke(w, ids));
  }
}
// The fork's clock runs ahead of the wall clock after the pools are recorded. A step's deadline is set from
// Date.now, so the drill keeps Date.now in step with the fork.
const wall = Date.now.bind(Date);
let ahead = 0;
Date.now = () => wall() + ahead;
async function step(plan: Parameters<typeof sendStep>[1]) {
  const t = Number((await pub.getBlock()).timestamp) * 1000;
  ahead = Math.max(0, t - wall());
  return waitTx((await sendStep(w, plan)).hash);
}
const heldCoins = (hs: Holding[]) => hs.filter((h) => !isCash(h.asset) && !reserveOf(h.asset)).map((h) => getAddress(h.asset));

await test.mine({ blocks: 1 });
await test.setBalance({ address: KEEPER, value: parseEther("5") });
console.log("chain", await pub.getChainId(), "block", await pub.getBlockNumber());
let s = await look("start");

// A. launch buys in a row: each spends the loose HYPE first
let open = heldCoins((await vaultHoldings()).holdings).length;
for (const coin of NEW) {
  try {
    const v = await vaultHoldings();
    await warm([poolId(launchKey(coin)), ...IDS, ...heldCoins(v.holdings).map((a) => poolId(launchKey(a)))]);
    const before = await pub.getBalance({ address: LIVE.vault });
    const plan = planBuy({ round: (await roundCount()) + 1, holdings: v.holdings, token: coin, coins: await coins(v.holdings, coin), openPositions: open, idle: before });
    const rc = await step(plan);
    const after = await pub.getBalance({ address: LIVE.vault });
    const paid = before + plan.unwrap - after;
    console.log(`A buy ${coin.slice(0, 8)}: slot ${f(plan.spend)} | loose HYPE before ${f(before)} | unwrapped ${f(plan.unwrap)} | paid ${f(paid)} | loose HYPE after ${f(after)} | the old plan would have left ${f(before + plan.spend - paid)} | gas ${rc.gasUsed}`);
    open++;
    s = await look("after buy");
  } catch (e: any) {
    console.log(`A buy ${coin.slice(0, 8)} did not run on the fork:`, String(e.shortMessage ?? e.message).split("\n")[0]);
  }
}

// A2. the baskets topped up while loose HYPE sits in the vault: the top up spends it before unwrapping cash.
// To make a top up due on the fork, a test wallet hands the vault WHYPE, as a profit taken would.
{
  const BOB = "0x00000000000000000000000000000000000b0b01" as Address;
  await test.setBalance({ address: BOB, value: parseEther("3") });
  const bob = createWalletClient({ account: BOB, chain: elysium, transport: http() }) as any;
  const W = parseAbi(["function deposit() payable", "function transfer(address,uint256) returns (bool)"]);
  await waitTx(await bob.writeContract({ address: WHYPE, abi: W, functionName: "deposit", value: parseEther("1") }));
  await waitTx(await bob.writeContract({ address: WHYPE, abi: W, functionName: "transfer", args: [LIVE.vault, parseEther("1")] }));
  let v = await vaultHoldings();
  const why = spreadDue(v.holdings, await coins(v.holdings));
  console.log("A2 rest due:", why);
  if (why) {
    await warm([...IDS, ...heldCoins(v.holdings).map((a) => poolId(launchKey(a)))]);
    v = await vaultHoldings();
    const before = v.native;
    const plan = planSpread({ round: (await roundCount()) + 1, holdings: v.holdings, coins: await coins(v.holdings), idle: before });
    const unwrap = plan.swaps.find((x) => lc(x.tokenIn) === lc(WHYPE))?.amount ?? 0n;
    const rc = await step(plan);
    const after = await pub.getBalance({ address: LIVE.vault });
    console.log(`A2 rest: bought ${plan.buys.map((x) => `${x.symbol} ${f(x.spend)}`).join(", ")} | loose HYPE before ${f(before)} | unwrapped ${f(unwrap)} of ${f(plan.spend)} | loose HYPE after ${f(after)} | gas ${rc.gasUsed}`);
    s = await look("after rest");
  }
}

// B. every coin sold, one by one, the way the bot sells: all HYPE wrapped back into cash
for (const coin of heldCoins((await vaultHoldings()).holdings)) {
  const v = await vaultHoldings();
  const hs = v.holdings.map((h) => (isCash(h.asset) ? { ...h, amount: h.amount + v.native } : h));
  if (!hs.some((h) => isCash(h.asset))) hs.push({ asset: WHYPE, amount: v.native });
  const plan = planSell({ round: (await roundCount()) + 1, holdings: hs, token: coin, coins: await coins(hs) });
  const rc = await step(plan);
  console.log(`B sell ${coin.slice(0, 8)}: at least ${f(plan.leastOut)} | gas ${rc.gasUsed}`);
  s = await look("after sell");
}

// C. the baskets set back to their share, if the rule says so
{
  const v = await vaultHoldings();
  const cs = await coins(v.holdings);
  const why = spreadDue(v.holdings, cs);
  console.log("C rest due:", why);
  if (why) {
    await warm(IDS);
    const v2 = await vaultHoldings();
    const plan = planSpread({ round: (await roundCount()) + 1, holdings: v2.holdings, coins: await coins(v2.holdings), idle: v2.native });
    const rc = await step(plan);
    console.log("C rest: bought", plan.buys.map((b) => `${b.symbol} ${f(b.spend)}`).join(", ") || "nothing", "| sold", plan.sells.map((x) => x.symbol).join(", ") || "nothing", "| gas", rc.gasUsed);
    s = await look("after rest");
  }
}
console.log("end: loose HYPE", f(s.native), "| everything outside the composite", f(s.loose));
