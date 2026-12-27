import { useEffect, useState } from 'react';
import { parseAbi, type Address } from 'viem';
import { publicClient } from './chain';
import { CONTRACTS } from './data';
import * as montra from './montra';
import type { ApiComposite, ApiToken } from './montra';

/** Montra's newest launches, refreshed while the page is open. */
export function useLatest(n = 50, everyMs = 20_000): ApiToken[] {
  const [list, setList] = useState<ApiToken[]>([]);
  useEffect(() => {
    let live = true;
    const run = () => montra.latest(n).then((x) => live && setList(x)).catch(() => {});
    run();
    const id = setInterval(run, everyMs);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [n, everyMs]);
  return list;
}

export function useMontraStats() {
  const [s, setS] = useState<{ tokensLaunched: number; launched24h: number } | null>(null);
  useEffect(() => {
    let live = true;
    montra.stats().then((x) => live && setS(x)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return s;
}

const lineageAbi = parseAbi(['function rounds() view returns (uint256)', 'function roundAt(uint256 round) view returns (address)']);

/** Every composite the vault has lived in, read from the lineage contract, oldest first. */
export function useLineage(lineage: string = CONTRACTS.lineage, tick = 0): Address[] | null {
  const [list, setList] = useState<Address[] | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const n = Number(await publicClient.readContract({ address: lineage as Address, abi: lineageAbi, functionName: 'rounds' }));
        const from = Math.max(1, n - 11);
        const out = await Promise.all(
          Array.from({ length: n - from + 1 }, (_, i) => publicClient.readContract({ address: lineage as Address, abi: lineageAbi, functionName: 'roundAt', args: [BigInt(from + i)] })),
        );
        if (live) setList(out as Address[]);
      } catch {
        if (live) setList((x) => x);
      }
    })();
    return () => {
      live = false;
    };
  }, [lineage, tick]);
  return list;
}

const WHYPE = '0xba876237b0f021a6c6d852d6c26e107997cc5e81';
const BASKETS = new Set([
  '0x78688be7f30a2c57614ea3ac62ad48bcc8c69806', // Bedrock
  '0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4', // Elon
  '0xc76051ec06d24f434d8cca2929c90af32fee3a66', // Megacap
  '0x78dcc3cd151357faf207bdc126bef46ef5d01df1', // Compute
]);
const compositeAbi = parseAbi(['function symbol() view returns (string)', 'function name() view returns (string)', 'function assets() view returns (address[])']);

// Chain reads for composites go one at a time, so the backup RPC is never flooded.
let chainQueue: Promise<unknown> = Promise.resolve();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function chainComposite(a: string): Promise<ApiComposite> {
  const run = async () => {
    for (let i = 0; ; i++) {
      try {
        return await readComposite(a);
      } catch (e) {
        if (i >= 2) throw e;
        await wait(800 * (i + 1));
      }
    }
  };
  const p = chainQueue.then(run, run);
  chainQueue = p.catch(() => {});
  return p;
}

/** What a composite holds, read from the chain when Montra's API does not answer: its coins, not their weights or date. */
async function readComposite(a: string): Promise<ApiComposite> {
  const address = a as Address;
  const [symbol, name, assets] = await Promise.all([
    publicClient.readContract({ address, abi: compositeAbi, functionName: 'symbol' }),
    publicClient.readContract({ address, abi: compositeAbi, functionName: 'name' }),
    publicClient.readContract({ address, abi: compositeAbi, functionName: 'assets' }),
  ]);
  const legs = await Promise.all(
    assets.map(async (x) => {
      const lx = x.toLowerCase();
      const sym = lx === WHYPE ? 'WHYPE' : String(await publicClient.readContract({ address: x, abi: compositeAbi, functionName: 'symbol' }));
      return { address: x, symbol: sym.toUpperCase(), kind: lx === WHYPE ? 'wrapped' : BASKETS.has(lx) ? 'composite' : 'launch', weightBps: 0 };
    }),
  );
  return { address: a, name, symbol, createdAt: 0, holders: 0, legs };
}

/** What Montra lists for each round: ticker, date made, legs. Keyed by lower case address. */
export function useComposites(list: readonly string[] | null): Record<string, ApiComposite> {
  const [map, setMap] = useState<Record<string, ApiComposite>>({});
  const key = (list || []).join(',');
  useEffect(() => {
    let live = true;
    (list || []).forEach((a) =>
      montra
        .composite(a)
        .catch(() => chainComposite(a))
        .then((c) => live && setMap((m) => ({ ...m, [a.toLowerCase()]: c })))
        .catch(() => {}),
    );
    return () => {
      live = false;
    };
  }, [key]);
  return map;
}

/** Adds .in to an element the first time it scrolls into view. */
export function reveal(el: HTMLElement | null) {
  if (!el || el.dataset.seen) return;
  el.dataset.seen = '1';
  const io = new IntersectionObserver(
    (es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))),
    { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
  );
  io.observe(el);
}
