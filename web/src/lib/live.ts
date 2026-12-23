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

/** What Montra lists for each round: ticker, date made, legs. Keyed by lower case address. */
export function useComposites(list: readonly string[] | null): Record<string, ApiComposite> {
  const [map, setMap] = useState<Record<string, ApiComposite>>({});
  const key = (list || []).join(',');
  useEffect(() => {
    let live = true;
    (list || []).forEach((a) =>
      montra
        .composite(a)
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
