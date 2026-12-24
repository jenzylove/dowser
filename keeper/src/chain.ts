// Elysium access for the keeper: live addresses, contract reads, the vault's holdings, pool spot prices,
// recorder pokes, and the desk step (simulated first, then sent).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeAbiParameters,
  http,
  keccak256,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { RESERVE, WHYPE, partRoute, type Coin, type Holding, type PoolKey, type Step } from "./plan.ts";

const KEEPER = join(dirname(fileURLToPath(import.meta.url)), "..");

// VAULT, DESK and LINEAGE in the environment point the keeper at another deployment (fork drills use this).
const at = (name: string, live: Address) => (process.env[name] as Address | undefined) || live;
export const LIVE: Record<"vault" | "desk" | "lineage" | "recorder" | "poolManager", Address> = {
  vault: at("VAULT", "0xd0a2114F6A382d2150eC343470f6C4588029dA90"),
  desk: at("DESK", "0x4aAd2aB6B28AA0160EF799ddADf7D28F23C1EAC2"),
  lineage: at("LINEAGE", "0xCd79E9bFD5BaFAF2e73b8C12F841713EDC9a3493"),
  recorder: "0xc8466c84792542A1363fBdE264d0876e4c1D66a5",
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1",
};

export const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: [process.env.RPC_URL || "https://rpc.montramarkets.xyz"] } },
});

function abiOf(name: string): Abi {
  return JSON.parse(readFileSync(join(KEEPER, "abi", `${name}.json`), "utf8"));
}
const errorsOf = (...names: string[]) => names.flatMap((n) => abiOf(n).filter((x: any) => x.type === "error"));
export const ABI = {
  vault: abiOf("DowserVault"),
  // the desk's calls revert with the vault's and the recorder's errors too: decode them all
  desk: [...abiOf("DowserDesk"), ...errorsOf("DowserVault", "DowserPriceRecorder", "DowserLineage")] as Abi,
  lineage: abiOf("DowserLineage"),
  recorder: abiOf("DowserPriceRecorder"),
};
const ERC20 = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;
const COMPOSITE = [
  { type: "function", name: "assets", stateMutability: "view", inputs: [], outputs: [{ type: "address[]" }] },
  { type: "function", name: "previewRedeem", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256[]" }] },
] as const;
const ZAP = "0x8D92c4691A737840C7555Fc00FbbB84df5190490" as Address;
const ZAP_KEY = { type: "tuple[][]", name: "routes", components: [
  { type: "address", name: "currency0" }, { type: "address", name: "currency1" }, { type: "uint24", name: "fee" },
  { type: "int24", name: "tickSpacing" }, { type: "address", name: "hooks" },
] } as const;
const ZAP_ABI = [
  { type: "function", name: "zapIn", stateMutability: "payable", outputs: [{ type: "uint256[]", name: "spent" }], inputs: [{ type: "tuple", name: "b", components: [
    { type: "address", name: "composite" }, { type: "uint256", name: "shares" }, ZAP_KEY,
    { type: "uint256[]", name: "maxSpend" }, { type: "address", name: "to" }, { type: "uint256", name: "deadline" },
  ] }] },
] as const;
const PM = [
  { type: "function", name: "extsload", stateMutability: "view", inputs: [{ type: "bytes32[]" }], outputs: [{ type: "bytes32[]" }] },
] as const;

export const pub = createPublicClient({ chain: elysium, transport: http(undefined, { retryCount: 2, timeout: 10_000 }) });

export function wallet(pk: Hex) {
  const account = privateKeyToAccount(pk);
  return createWalletClient({ account, chain: elysium, transport: http(undefined, { timeout: 20_000 }) });
}

/** The round the vault holds and, coin by coin, what it would have after redeeming it all, idle dust included. */
export async function vaultHoldings(): Promise<{ round: Address; shares: bigint; holdings: Holding[]; native: bigint; supply: bigint }> {
  const round = (await pub.readContract({ address: LIVE.vault, abi: ABI.vault, functionName: "current" })) as Address;
  const shares = (await pub.readContract({ address: LIVE.vault, abi: ABI.vault, functionName: "held" })) as bigint;
  const assets = await pub.readContract({ address: round, abi: COMPOSITE, functionName: "assets" });
  const out = shares === 0n ? assets.map(() => 0n) : await pub.readContract({ address: round, abi: COMPOSITE, functionName: "previewRedeem", args: [shares] });
  const idle = await Promise.all(assets.map((a) => pub.readContract({ address: a, abi: ERC20, functionName: "balanceOf", args: [LIVE.vault] })));
  const native = await pub.getBalance({ address: LIVE.vault });
  const supply = (await pub.readContract({ address: LIVE.vault, abi: ABI.vault, functionName: "totalSupply" })) as bigint;
  return { round, shares, native, supply, holdings: assets.map((a, i) => ({ asset: a, amount: out[i] + idle[i] })) };
}

export async function roundCount(): Promise<number> {
  return Number(await pub.readContract({ address: LIVE.lineage, abi: ABI.lineage, functionName: "rounds" }));
}

/** v4 slot0 of many pools in one call: pools live in mapping slot 6 of the pool manager. */
export async function spots(ids: Hex[]): Promise<bigint[]> {
  if (ids.length === 0) return [];
  const slots = ids.map((id) => keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [id, 6n])));
  const words = await pub.readContract({ address: LIVE.poolManager, abi: PM, functionName: "extsload", args: [slots] });
  return words.map((w) => BigInt(w) & ((1n << 160n) - 1n));
}

export async function coinOf(key: PoolKey, id: Hex): Promise<Coin> {
  const [sqrtPriceX96] = await spots([id]);
  if (sqrtPriceX96 === 0n) throw new Error("pool not initialised");
  return { key, sqrtPriceX96 };
}

/**
 * What Montra's zap charges, right now, to make one whole share of the reserve: the basket's parts and the HYPE
 * each costs per share, fees and price move included. Asked by simulating a small mint from `from`, which must
 * hold `probe` HYPE; nothing is sent.
 */
export async function quoteReserveMint(from: Address, probe = 30_000_000_000_000_000n): Promise<{ parts: Address[]; partCost: bigint[]; perShare: bigint }> {
  const E18 = 10n ** 18n;
  const parts = [...(await pub.readContract({ address: RESERVE.asset, abi: COMPOSITE, functionName: "assets" }))];
  const routes = parts.map((p) => {
    const r = partRoute(p);
    if (!r) throw new Error(`no route for ${p}`);
    return r;
  });
  const shares = E18 / 10n; // a tenth of a share, about 0.015 HYPE
  const sim = await pub.simulateContract({
    address: ZAP,
    abi: ZAP_ABI,
    functionName: "zapIn",
    args: [{ composite: RESERVE.asset, shares, routes, maxSpend: parts.map(() => probe), to: from, deadline: BigInt(Math.floor(Date.now() / 1000) + 120) }],
    value: probe,
    account: from,
  });
  const partCost = (sim.result as readonly bigint[]).map((x) => (x * E18) / shares);
  return { parts, partCost, perShare: partCost.reduce((a, b) => a + b, 0n) };
}

export function isCash(a: string) {
  return a.toLowerCase() === WHYPE.toLowerCase();
}

export type Wallet = ReturnType<typeof wallet>;

export async function poke(w: Wallet, ids: Hex[]): Promise<Hex> {
  // a fixed, roomy gas limit: a pool's first record writes fresh storage, and unused gas is not charged
  const gas = 80_000n + 70_000n * BigInt(ids.length);
  return w.writeContract({ address: LIVE.recorder, abi: ABI.recorder, functionName: "pokeIds", args: [ids], chain: elysium, account: w.account!, gas });
}

/** Simulates the step as the keeper, then sends it. Returns the hash, or throws the revert reason. */
export async function sendStep(w: Wallet, s: Step): Promise<{ hash: Hex; newShares: bigint }> {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 120);
  // a step that makes a basket inside the roll goes through stepNest; every other step through step
  const functionName = s.nest ? "stepNest" : "step";
  const args = s.nest ? [s.seed, s.minNewShares, s.swaps, s.nest, deadline] : [s.seed, s.minNewShares, s.swaps, deadline];
  const sim = await pub.simulateContract({
    address: LIVE.desk,
    abi: ABI.desk,
    functionName,
    args,
    value: s.seedValue,
    account: w.account!,
  });
  const [, newShares] = sim.result as [Address, bigint];
  const gas = await pub.estimateContractGas({ address: LIVE.desk, abi: ABI.desk, functionName, args, value: s.seedValue, account: w.account! });
  const hash = await w.writeContract({ ...sim.request, gas: (gas * 13n) / 10n });
  return { hash, newShares };
}

export async function waitTx(hash: Hex) {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (r.status !== "success") throw new Error(`reverted ${hash}`);
  return r;
}
