import { useEffect, useState } from 'react';
import type { ProofRun, Round, State } from './types';

// Where the keeper publishes. Same origin /data by default.
export const DATA_BASE = (import.meta.env.VITE_DATA_URL as string | undefined)?.replace(/\/$/, '') || '/data';

// Engine tick length used to call data stale (older than two ticks).
const TICK_MS = Number(import.meta.env.VITE_TICK_MIN || 15) * 60e3;

export type Load<T> =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error' }
  | { status: 'ok'; data: T; sample: boolean };

const cache = new Map<string, Promise<Load<unknown>>>();

async function fetchJson<T>(name: string): Promise<Load<T>> {
  try {
    const r = await fetch(`${DATA_BASE}/${name}.json`, { cache: 'no-store' });
    if (r.status === 404) return { status: 'missing' };
    if (!r.ok) return { status: 'error' };
    const type = r.headers.get('content-type') || '';
    // A static host may answer a missing file with the app shell.
    if (type.includes('text/html')) return { status: 'missing' };
    const data = (await r.json()) as T;
    return { status: 'ok', data, sample: r.headers.get('x-dowser-sample') === '1' };
  } catch {
    return { status: 'error' };
  }
}

export function useData<T>(name: 'state' | 'rounds' | 'proof'): Load<T> {
  const [v, setV] = useState<Load<T>>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    const run = () => {
      const p = fetchJson<T>(name);
      cache.set(name, p as Promise<Load<unknown>>);
      p.then((x) => live && setV((prev) => (x.status === 'ok' || prev.status !== 'ok' ? x : prev)));
    };
    const hit = cache.get(name) as Promise<Load<T>> | undefined;
    if (hit) hit.then((x) => live && setV(x));
    else run();
    const id = name === 'state' ? window.setInterval(run, 60_000) : 0;
    return () => {
      live = false;
      if (id) clearInterval(id);
    };
  }, [name]);
  return v;
}

export const useState_ = () => useData<State>('state');
export const useRounds = () => useData<Round[]>('rounds');

// proof.json is one replay result, or a list of them (train and test).
export function useProof(): Load<ProofRun[]> {
  const v = useData<ProofRun | ProofRun[] | { runs: ProofRun[] }>('proof');
  if (v.status !== 'ok') return v;
  const d = v.data;
  const runs = Array.isArray(d) ? d : 'runs' in d ? d.runs : [d];
  return { status: 'ok', data: runs, sample: v.sample };
}

export function isStale(s: State, now = Date.now()): boolean {
  return Boolean(s.stale) || now - s.generatedAt > 2 * TICK_MS;
}

export const ZERO = '0x0000000000000000000000000000000000000000';
export const isLive = (a?: string | null) => Boolean(a && /^0x[0-9a-fA-F]{40}$/.test(a) && a.toLowerCase() !== ZERO);
