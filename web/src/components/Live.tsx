import type { ReactNode } from 'react';
import { FEED_DOWN, FEED_LATE, type Load } from '../lib/data';
import { ago, bar, mult } from '../lib/format';
import type { FeedCheck, FeedState } from '../lib/types';

export const modeWord = (s: FeedState) => (s.mode === 'live' ? 'Live' : 'Watching');
export const modeLine = (s: FeedState) =>
  s.mode === 'live' ? 'The keeper trades the vault on chain.' : 'The keeper judges every launch and sends nothing yet.';

/** Why a check passed or failed, in words. */
export function whyWords(c: FeedCheck, buyersBar = 50, pxBar = 1.5, mode: 'live' | 'watch' = 'live'): string {
  if (c.pass) return mode === 'live' ? 'Passed. Bought.' : 'Passed. The keeper is only watching, so nothing was bought.';
  const w = c.why.toLowerCase();
  if (w.includes('no trade')) return 'No trades by two minutes.';
  if (w.includes('buyer')) return `${c.buyers} buyers, needs ${buyersBar}.`;
  if (w.includes('already') && c.px) return `Already ${mult(c.px)}, the bar is ${bar(pxBar)}.`;
  return c.why.charAt(0).toUpperCase() + c.why.slice(1) + (c.why.endsWith('.') ? '' : '.');
}

/** One plain sentence when the feed is down or late, else nothing. */
export function FeedNote({ load, children }: { load: Load<unknown>; children?: ReactNode }) {
  if (load.status === 'down') return <p className="note">{children || FEED_DOWN}</p>;
  if (load.status === 'ok' && load.late) return <p className="note note-warn">{FEED_LATE}</p>;
  return null;
}

export function Since({ at, now }: { at: number; now: number }) {
  return <>{ago(at, now)}</>;
}
