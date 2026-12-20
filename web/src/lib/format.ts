export const EXPLORER = 'https://elysium.kinetiq.xyz';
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

export function mult(x?: number): string {
  if (x === undefined || Number.isNaN(x)) return '';
  if (x >= 100) return `${num(x, 0)}x`;
  return `${x.toFixed(2)}x`;
}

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
