import { useEffect, useState } from 'react';
import * as montra from './montra';
import { replayExit, RULE, type Replay } from './rule';
import type { FeedCheck } from './types';

/** What buying at two minutes would have done, replayed on the coin's real trades with the live exit rule. */
export interface Outcome {
  token: string;
  replay?: Replay;
  failed?: boolean;
}

const KEY = 'dowser:replays:v1';
const store = (): Record<string, Replay> => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
};

/** Replays every live check, one coin at a time. A finished replay (six hours past) is kept for the visit. */
export function useReplays(checks: FeedCheck[]): Record<string, Outcome> {
  const [out, setOut] = useState<Record<string, Outcome>>({});
  const list = checks.map((c) => c.token.toLowerCase()).join(',');
  useEffect(() => {
    if (!list) return;
    let live = true;
    const saved = store();
    (async () => {
      for (const a of list.split(',')) {
        if (!live) return;
        if (saved[a]) {
          setOut((o) => ({ ...o, [a]: { token: a, replay: saved[a] } }));
          continue;
        }
        try {
          const t = await montra.token(a);
          const now = Date.now();
          const until = Math.min(now, t.launchedAt + RULE.checkMs + RULE.holdMs + 60_000);
          const r = replayExit(t.launchedAt, await montra.tradesUntil(a, until), now);
          if (!r.open) {
            saved[a] = r;
            try {
              sessionStorage.setItem(KEY, JSON.stringify(saved));
            } catch {}
          }
          if (live) setOut((o) => ({ ...o, [a]: { token: a, replay: r } }));
        } catch {
          if (live) setOut((o) => ({ ...o, [a]: { token: a, failed: true } }));
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [list]);
  return out;
}
