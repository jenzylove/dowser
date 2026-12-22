// Walks the real user flow on a built site in Chrome, with a real wallet plugged in: the keeper key signs.
// Home, check a coin, the vault, connect, put in, take out, moves, proof. One screenshot per step.
// Usage: node scripts/flow.mjs <baseUrl> <outDir> <hypeIn> [withdraw]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createWalletClient, http, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const [base = 'http://localhost:4173', out = 'C:/Users/LENOVO/dowser-launch/flow', hypeIn = '0.003', doOut] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const RPC = 'https://rpc.montramarkets.xyz';
const chain = defineChain({ id: 99901, name: 'Elysium', nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const env = fs.readFileSync(path.join(import.meta.dirname, '..', '..', '.env'), 'utf8');
const account = privateKeyToAccount(env.match(/^KEEPER_PRIVATE_KEY=(.*)$/m)[1].trim());
const wallet = createWalletClient({ account, chain, transport: http(RPC) });

async function rpc(method, params) {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account.address];
  if (method === 'eth_chainId') return '0x' + (99901).toString(16);
  if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
  if (method === 'eth_sendTransaction') {
    const t = params[0];
    return wallet.sendTransaction({ to: t.to, data: t.data, value: t.value ? BigInt(t.value) : 0n, gas: t.gas ? BigInt(t.gas) : undefined });
  }
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then((x) => x.json());
  if (r.error) throw new Error(r.error.message);
  return r.result;
}

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.exposeFunction('__wallet', async (m, p) => {
  try {
    return { ok: await rpc(m, p) };
  } catch (e) {
    return { err: String(e.shortMessage || e.message) };
  }
});
await ctx.addInitScript(() => {
  window.ethereum = {
    request: async ({ method, params }) => {
      const r = await window.__wallet(method, params || []);
      if (r.err) throw Object.assign(new Error(r.err), { code: -32000 });
      return r.ok;
    },
    on() {},
    removeListener() {},
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
let n = 0;
const shot = async (name) => {
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`) });
  console.log('shot', name);
};

await page.goto(base + '/', { waitUntil: 'networkidle' });
await shot('home');
await page.click('text=Check any coin');
await page.waitForURL('**/demo');
await page.fill('input', 'PURL');
await page.waitForTimeout(2500);
await shot('demo-search');
await page.locator('.pick-list button').first().click();
await page.waitForSelector('text=THE SALE', { timeout: 120_000 }).catch(() => {});
await page.waitForTimeout(2000);
await shot('demo-verdict');
await page.locator('text=THE SALE').first().scrollIntoViewIfNeeded().catch(() => {});
await shot('demo-sale');

await page.goto(base + '/vault', { waitUntil: 'networkidle' });
await shot('vault');
await page.click('text=Connect wallet');
await page.waitForTimeout(4000);
await shot('vault-connected');
await page.fill('input[aria-label="HYPE to put in"]', hypeIn);
await page.click('button:has-text("Put in")');
await page.waitForSelector('text=Your DOWSER is in your wallet', { timeout: 120_000 }).catch(() => {});
await page.waitForTimeout(4000);
await shot('vault-put-in');
if (doOut) {
  await page.click('button:has-text("Take all out")');
  await page.waitForSelector('text=Your share of the cash', { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(4000);
  await shot('vault-taken-out');
}
await page.goto(base + '/moves', { waitUntil: 'networkidle' });
await shot('moves');
await page.goto(base + '/proof', { waitUntil: 'networkidle' });
await shot('proof');
await browser.close();
console.log(errors.length ? 'page errors: ' + errors.join(' | ') : 'no page errors');
