import { useEffect, useState } from 'react';
import type { FeedCheck, FeedRound, FeedState, Proof } from './types';

// Where the keeper publishes. Set VITE_DATA_URL for a deploy; local dev reads a keeper on port 8787.
export const DATA_BASE = ((import.meta.env.VITE_DATA_URL as string | undefined) || 'http://localhost:8787').replace(/\/$/, '');

export type Load<T> =
  | { status: 'loading' }
  | { status: 'down' } // never answered
  | { status: 'ok'; data: T; late: boolean; sample?: boolean }; // late: the last poll failed, data is from the poll before

const memo = new Map<string, Load<unknown>>();

async function fetchJson<T>(url: string): Promise<{ data: T; sample: boolean } | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) return null;
    // A static host may answer a missing file with the app shell.
    if ((r.headers.get('content-type') || '').includes('text/html')) return null;
    return { data: (await r.json()) as T, sample: r.headers.get('x-dowser-sample') === '1' };
  } catch {
    return null;
  }
}

function usePoll<T>(url: string, everyMs: number): Load<T> {
  const [v, setV] = useState<Load<T>>(() => (memo.get(url) as Load<T>) || { status: 'loading' });
  useEffect(() => {
    let live = true;
    const run = async () => {
      const x = await fetchJson<T>(url);
      if (!live) return;
      setV((prev) => {
        const next: Load<T> = x
          ? { status: 'ok', data: x.data, late: false, sample: x.sample }
          : prev.status === 'ok'
            ? { ...prev, late: true }
            : { status: 'down' };
        memo.set(url, next);
        return next;
      });
    };
    run();
    const id = everyMs ? window.setInterval(run, everyMs) : 0;
    return () => {
      live = false;
      if (id) clearInterval(id);
    };
  }, [url, everyMs]);
  return v;
}

export const useFeedState = () => usePoll<FeedState>(`${DATA_BASE}/state.json`, 10_000);
export const useRounds = () => usePoll<FeedRound[]>(`${DATA_BASE}/rounds.json`, 30_000);
export const useChecks = () => usePoll<FeedCheck[]>(`${DATA_BASE}/checks.json`, 30_000);
export const useProof = () => usePoll<Proof>('/data/proof.json', 0);

/** A clock that ticks, for ages and countdowns. */
export function useNow(everyMs = 1000): number {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setN(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return n;
}

export const FEED_DOWN = 'The keeper feed is not reachable right now.';
export const FEED_LATE = 'The keeper feed stopped answering. These numbers are from its last answer.';

export const ZERO = '0x0000000000000000000000000000000000000000';
export const isLive = (a?: string | null) => Boolean(a && /^0x[0-9a-fA-F]{40}$/.test(a) && a.toLowerCase() !== ZERO);

// The live contracts on Elysium. The feed names them too; these are the fallback for the proof page.
export const CONTRACTS = {
  vault: '0xd0a2114F6A382d2150eC343470f6C4588029dA90',
  desk: '0x4aAd2aB6B28AA0160EF799ddADf7D28F23C1EAC2',
  lineage: '0xCd79E9bFD5BaFAF2e73b8C12F841713EDC9a3493',
  recorder: '0xc8466c84792542A1363fBdE264d0876e4c1D66a5',
} as const;

export const COMPOSITES = 'https://composites.montramarkets.xyz';
export const compositeUrl = (a: string) => `${COMPOSITES}/c/${a.toLowerCase()}`;
