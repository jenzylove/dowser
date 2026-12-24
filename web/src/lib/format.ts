import { elysium } from './chain';

export const EXPLORER = elysium.blockExplorers.default.url;
export const MONTRA = 'https://montramarkets.xyz';

export const pct = (x?: number, digits = 0) =>
  x === undefined || x === null || Number.isNaN(x) ? '' : `${(x * 100).toFixed(digits)}%`;

// Signed change in words, never with a minus sign.
export function change(x?: number): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '';
  if (Math.abs(x) < 0.005) return 'flat';
  return `${x > 0 ? 'up' : 'down'} ${Math.round(Math.abs(x) * 100).toLocaleString('en-US')}%`;
}

export function num(x?: number, digits = 0): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '';
  return x.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function compact(x?: number): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '';
  if (Math.abs(x) >= 1e6) return `${(x / 1e6).toFixed(x >= 1e7 ? 0 : 1)}M`;
  if (Math.abs(x) >= 1e4) return `${(x / 1e3).toFixed(0)}K`;
  return num(x, x < 10 ? 2 : 0);
}

export function mult(x?: number, digits = 2): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '';
  if (x >= 100) return `${num(x, 0)}x`;
  return `${x.toFixed(digits)}x`;
}

/** A rule line like 1.5x or 5x, with no padding zeros. */
export const bar = (x: number) => `${Number(x.toFixed(3))}x`;

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function until(ms: number, now = Date.now()): string {
  const m = Math.round((ms - now) / 60e3);
  if (m <= 0) return 'now';
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return `in ${h} h ${m % 60} min`;
}

export function age(launchedAt: number, now = Date.now()): string {
  const h = (now - launchedAt) / 3600e3;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} hours`;
  return `${Math.round(h / 24)} days`;
}

export function when(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const txUrl = (h: string) => `${EXPLORER}/tx/${h}`;
export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const tokenUrl = (a: string) => `${MONTRA}/token/${a}`;

/** "Bedrock", or "Bedrock, Elon, Megacap and Compute". */
export const listWords = (xs: string[]) => (xs.length < 2 ? xs[0] || '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** The Montra baskets the vault rests in now, in words, and whether there is more than one. */
export function restWords(st?: { reserve?: { name: string }; reserves?: { name: string }[] }): { names: string; many: boolean; count: number } | undefined {
  const names = (st?.reserves?.length ? st.reserves : st?.reserve ? [st.reserve] : []).map((r) => r.name);
  if (!names.length) return undefined;
  return { names: listWords(names), many: names.length > 1, count: names.length };
}

// A multiple as a gain in words, never with a minus sign: 1.049 reads "up 4.9%".
export function gain(m?: number, digits = 1): string {
  if (m === undefined || m === null || Number.isNaN(m)) return '';
  const d = (m - 1) * 100;
  if (Math.abs(d) < 0.05) return 'flat';
  return `${d > 0 ? 'up' : 'down'} ${Math.abs(d).toFixed(digits)}%`;
}

export function hype(x?: number): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '';
  const a = Math.abs(x);
  const digits = a === 0 ? 0 : a < 0.001 ? 6 : a < 0.1 ? 4 : a < 10 ? 3 : 1;
  return `${x.toFixed(digits)} HYPE`;
}

/** Duration in words: 1 h 12 min, 4 min 10 s, 38 s. */
export function dur(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${s % 60 && m < 10 ? ` ${s % 60} s` : ''}`;
  const h = Math.floor(m / 60);
  return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC' });
}

/** A price in HYPE per token, readable at any size. */
export function price(x?: number): string {
  if (x === undefined || x === null || !Number.isFinite(x) || x <= 0) return '';
  if (x >= 0.01) return x.toFixed(4);
  const e = Math.floor(Math.log10(x));
  return x.toFixed(Math.min(18, 2 - e));
}
