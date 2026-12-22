// Deposit HYPE into the vault from the keeper wallet, through the same path the website uses.
//   KEEPER_PRIVATE_KEY=... npx tsx keeper/src/deposit.ts <hype>
import { createPublicClient, createWalletClient, defineChain, http, parseEther, formatEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { buyWithHype, planDeposit } from "../../web/src/lib/buy.ts";
const chain = defineChain({ id: 99901, name: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.montramarkets.xyz"] } } });
const pub = createPublicClient({ chain, transport: http() });
const account = privateKeyToAccount(process.env.KEEPER_PRIVATE_KEY as Hex);
const w = createWalletClient({ account, chain, transport: http() });
const value = parseEther(process.argv[2] ?? "0.005");
const p = await planDeposit(pub as any, account.address, value);
console.log("shares", p.buy.shares, "minOut", p.minOut);
const before = await pub.getBalance({ address: account.address });
const hash = await buyWithHype(w as any, pub as any, account.address, value);
const r = await pub.waitForTransactionReceipt({ hash });
const after = await pub.getBalance({ address: account.address });
console.log("status", r.status, "tx", hash, "HYPE out incl gas", formatEther(before - after));
