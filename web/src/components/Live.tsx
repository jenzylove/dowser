import type { ReactNode } from 'react';
import { FEED_DOWN, FEED_LATE, type Load } from '../lib/data';
import { ago, bar, mult } from '../lib/format';
import type { FeedCheck, FeedState } from '../lib/types';

/** True when the bot has not heard from Montra's launch list for three minutes, so it cannot see launches. */
export const blind = (s: FeedState) => (typeof s.montraOkAt === 'number' ? s.generatedAt - (s.montraOkAt || s.startedAt) > 180_000 : false);
export const modeWord = (s: FeedState) => (blind(s) ? 'Waiting for Montra' : s.mode === 'live' ? 'Live' : 'Watching');
export const modeLine = (s: FeedState) =>
  blind(s)
    ? "Montra's launch data is not answering, so Dowser cannot see new launches. It picks up again by itself when Montra is back."
    : s.mode === 'live'
      ? 'Dowser is trading the vault right now.'
      : 'Dowser is checking every launch.';

/** Why a check passed or failed, in words. */
/** When the bot was switched from watching to trading the vault. */
export const LIVE_SINCE = Date.UTC(2026, 11, 24, 0, 1);

export function whyWords(c: FeedCheck, buyersBar = 50, pxBar = 1.5, bought = false): string {
  // "Bought" is said only when a buy for this coin is on the trade list.
  if (c.pass) return bought ? 'Passed. Bought.' : c.at < LIVE_SINCE ? 'Passed the check. Dowser was still in watch mode.' : 'Passed the check.';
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
