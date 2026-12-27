import { createPublicClient, createWalletClient, custom, defineChain, fallback, http, type Address, type EIP1193Provider } from 'viem';

export const elysium = defineChain({
  id: 99901,
  name: 'Elysium',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.montramarkets.xyz', 'https://rpc.elysium.kinetiq.xyz'] } },
  blockExplorers: { default: { name: 'Elysium explorer', url: 'https://elysium.kinetiq.xyz' } },
});

// Montra's RPC first; Kinetiq's Elysium RPC when Montra's does not answer.
export const publicClient = createPublicClient({
  chain: elysium,
  transport: fallback([http('https://rpc.montramarkets.xyz', { timeout: 8_000 }), http('https://rpc.elysium.kinetiq.xyz', { timeout: 10_000 })]),
});

declare global {
  interface Window { ethereum?: EIP1193Provider }
}

export const hasWallet = () => typeof window !== 'undefined' && Boolean(window.ethereum);

export async function connect(): Promise<Address> {
  const eth = window.ethereum;
  if (!eth) throw new Error('no wallet');
  const [account] = (await eth.request({ method: 'eth_requestAccounts' })) as Address[];
  await ensureChain();
  return account;
}

export async function ensureChain() {
  const eth = window.ethereum!;
  const hex = `0x${elysium.id.toString(16)}`;
  const current = (await eth.request({ method: 'eth_chainId' })) as string;
  if (current?.toLowerCase() === hex) return;
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
  } catch (e) {
    const code = (e as { code?: number })?.code;
    if (code !== 4902 && code !== -32603) throw e;
    await eth.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: hex,
        chainName: 'Elysium',
        nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
        rpcUrls: elysium.rpcUrls.default.http as unknown as string[],
        blockExplorerUrls: [elysium.blockExplorers.default.url],
      }],
    });
  }
}

export const walletClient = (account: Address) =>
  createWalletClient({ account, chain: elysium, transport: custom(window.ethereum!) });

// One plain sentence for any wallet or chain failure. Never a code.
export function plainError(e: unknown): string {
  const code = (e as { code?: number })?.code;
  const msg = String((e as { shortMessage?: string; message?: string })?.shortMessage || (e as Error)?.message || '').toLowerCase();
  if (code === 4001 || msg.includes('rejected') || msg.includes('denied')) return 'You closed the request in your wallet, so nothing was sent.';
  if (msg.includes('insufficient')) return 'Your wallet does not have enough HYPE for this and the gas.';
  if (msg.includes('no wallet')) return 'No wallet was found in this browser.';
  if (msg.includes('price') || msg.includes('slippage')) return 'The price moved too far, so the vault refused it. Try again in a minute.';
  return 'That did not go through. Nothing was taken. Try again in a minute.';
}
