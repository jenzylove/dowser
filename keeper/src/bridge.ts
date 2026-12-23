// Bring HYPE from HyperEVM to Elysium for the keeper wallet. It arrives 1:1 at the same address.
//   npx tsx --env-file=.env keeper/src/bridge.ts <hype>
// Elysium is an Arbitrum Orbit chain: the way in is depositEth() on its inbox on HyperEVM.
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseAbi, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const INBOX = "0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff";
const hyperevm = defineChain({ id: 999, name: "HyperEVM", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.hyperliquid.xyz/evm"] } } });
const elysium = defineChain({ id: 99901, name: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.montramarkets.xyz"] } } });
const abi = parseAbi(["function depositEth() payable returns (uint256)"]);

const account = privateKeyToAccount(process.env.KEEPER_PRIVATE_KEY as Hex);
const from = createPublicClient({ chain: hyperevm, transport: http() });
const to = createPublicClient({ chain: elysium, transport: http() });
const w = createWalletClient({ account, chain: hyperevm, transport: http() });
const value = parseEther(process.argv[2] ?? "0");
if (value <= 0n) throw new Error("say how much HYPE to bring over");

const before = await to.getBalance({ address: account.address });
await from.simulateContract({ account, address: INBOX, abi, functionName: "depositEth", value });
const hash = await w.writeContract({ address: INBOX, abi, functionName: "depositEth", value });
const r = await from.waitForTransactionReceipt({ hash });
console.log("sent", formatEther(value), "HYPE, status", r.status, "tx", hash);
for (let i = 0; i < 90; i++) {
  const now = await to.getBalance({ address: account.address });
  if (now > before) {
    console.log("arrived on Elysium, balance", formatEther(now));
    process.exit(0);
  }
  await new Promise((s) => setTimeout(s, 10_000));
}
console.log("not seen on Elysium after 15 minutes, check again later");
