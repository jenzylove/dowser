import { useEffect, useMemo, useRef, useState } from 'react';
import { dur, mult } from '../lib/format';
import type { Replay, Rule } from '../lib/rule';

interface Pt { t: number; price: number }

interface Props {
  trades: Pt[];
  launchedAt: number;
  rule: Rule;
  replay?: Replay;
  end: number; // last time shown
  height?: number;
}

const reasonWord: Record<string, string> = { target: 'target', floor: 'floor', trail: 'trailing stop', time: 'six hours up' };

// A coin's real price path, launch to exit. The first two minutes get their own stretch of the axis,
// so the check is as visible as the six hours after it. Prices read as multiples of the entry.
export default function PathChart({ trades, launchedAt, rule, replay, end, height = 380 }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(820);
  const [hx, setHx] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const narrow = W < 560;
  const pad = { l: narrow ? 40 : 52, r: narrow ? 14 : 24, t: 28, b: 34 };
  const T = launchedAt + rule.checkMs;

  const g = useMemo(() => {
    const pts = trades.filter((x) => x.t <= end && x.price > 0);
    if (pts.length < 2) return null;
    const before = pts.filter((x) => x.t <= T);
    const base = replay?.entry?.price ?? (before.length ? before[before.length - 1].price : pts[0].price);
    // thin to about two points per pixel, keeping highs and lows
    const span = end - launchedAt || 1;
    const cut = pad.l + (W - pad.l - pad.r) * (narrow ? 0.26 : 0.2);
    const x = (t: number) =>
      t <= T
        ? pad.l + ((t - launchedAt) / rule.checkMs) * (cut - pad.l)
        : cut + ((t - T) / Math.max(1, end - T)) * (W - pad.r - cut);
    const buckets = new Map<number, Pt[]>();
    for (const p of pts) {
      const k = Math.round(x(p.t) * 1.5);
      const b = buckets.get(k);
      if (b) b.push(p);
      else buckets.set(k, [p]);
    }
    const thin: Pt[] = [];
    for (const b of buckets.values()) {
      if (b.length <= 2) thin.push(...b);
      else {
        const hi = b.reduce((m, p) => (p.price > m.price ? p : m));
        const lo = b.reduce((m, p) => (p.price < m.price ? p : m));
        thin.push(...[b[0], hi, lo, b[b.length - 1]].sort((a, c) => a.t - c.t));
      }
    }
    const rel = thin.map((p) => p.price / base);
    const marks = [rule.tp, rule.sl, 1];
    let lo = Math.log10(Math.min(...rel, ...(replay?.entry ? marks : [1])) * 0.85);
    let hi = Math.log10(Math.max(...rel, ...(replay?.entry ? marks : [1])) * 1.15);
    if (hi - lo < 0.4) {
      hi += 0.2;
      lo -= 0.2;
    }
    const y = (m: number) => pad.t + (1 - (Math.log10(Math.max(m, 1e-12)) - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const d = thin.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.price / base).toFixed(1)}`).join('');
    const ticks: number[] = [];
    for (let e = Math.floor(lo); e <= Math.ceil(hi); e++)
      for (const m of [1, 2, 5]) {
        const v = m * 10 ** e;
        if (Math.log10(v) >= lo && Math.log10(v) <= hi) ticks.push(v);
      }
    return { x, y, d, ticks, base, cut, span, thin };
  }, [trades, end, launchedAt, T, replay, rule, W, H, narrow, pad.l, pad.r, pad.t, pad.b]);

  if (!g) return <p className="note">Too few trades to draw a path.</p>;
  const { x, y, base } = g;
  const e = replay?.entry;
  const ex = replay?.exit;
  const pk = replay?.peak;
  const hoverPt = hx === null ? null : g.thin.reduce((m, p) => (Math.abs(x(p.t) - hx) < Math.abs(x(m.t) - hx) ? p : m), g.thin[0]);

  return (
    <div className="pc" ref={box}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label="The coin's real price path, with the two minute check, the entry, the trailing stop and the exit"
        onMouseMove={(ev) => {
          const r = (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((ev.clientX - r.left) / r.width) * W;
          setHx(px >= pad.l && px <= W - pad.r ? px : null);
        }}
        onMouseLeave={() => setHx(null)}
      >
        <rect x={pad.l} y={pad.t} width={g.cut - pad.l} height={H - pad.t - pad.b} className="pc-zone" />
        <text x={pad.l + 6} y={H - pad.b - 8} className="pc-zone-lbl">
          {narrow ? 'two min' : 'first two minutes'}
        </text>
        {g.ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className={`pc-grid${v === 1 ? ' pc-one' : ''}`} />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="pc-tick">
              {`${v}x`}
            </text>
          </g>
        ))}
        <line x1={g.cut} x2={g.cut} y1={pad.t - 10} y2={H - pad.b} className="pc-check" />
        <text x={g.cut + 6} y={pad.t - 12} className="pc-check-lbl">
          the check
        </text>
        {e && (
          <>
            <line x1={x(e.t)} x2={W - pad.r} y1={y(rule.tp)} y2={y(rule.tp)} className="pc-bound" />
            <text x={W - pad.r - 4} y={y(rule.tp) - 6} textAnchor="end" className="pc-bound-lbl">
              target {rule.tp}x
            </text>
            <line x1={x(e.t)} x2={W - pad.r} y1={y(rule.sl)} y2={y(rule.sl)} className="pc-bound" />
            <text x={W - pad.r - 4} y={y(rule.sl) + 14} textAnchor="end" className="pc-bound-lbl">
              floor {rule.sl}x
            </text>
          </>
        )}
        <path d={g.d} className="pc-path" pathLength={1} key={g.d.length} />
        {e && <TrailPath replay={replay!} g={g} rule={rule} end={end} />}
        {e && (
          <g transform={`translate(${x(e.t)},${y(1)})`} className="pc-mk pc-mk-entry">
            <circle r={6} />
            <text x={-10} y={-12} textAnchor="end">
              buy
            </text>
          </g>
        )}
        {pk && e && pk.price > e.price * 1.02 && (
          <g transform={`translate(${x(pk.t)},${y(pk.price / base)})`} className="pc-mk pc-mk-peak">
            <circle r={4.5} />
            <text y={-12} textAnchor="middle">
              peak {mult(pk.price / base)}
            </text>
          </g>
        )}
        {ex && (
          <g transform={`translate(${x(ex.t)},${y(ex.price / base)})`} className={`pc-mk pc-mk-exit pc-${(replay?.mult ?? 1) >= 1 ? 'up' : 'down'}`}>
            <circle r={7} />
            <text x={x(ex.t) > W - 190 ? -12 : 12} y={narrow ? 24 : -12} textAnchor={x(ex.t) > W - 190 ? 'end' : 'start'}>
              sold, {reasonWord[ex.reason]}
            </text>
          </g>
        )}
        <text x={pad.l} y={H - 10} className="pc-tick">
          launch
        </text>
        <text x={g.cut} y={H - 10} textAnchor="middle" className="pc-tick">
          {dur(rule.checkMs)}
        </text>
        <text x={W - pad.r} y={H - 10} textAnchor="end" className="pc-tick">
          {dur(end - launchedAt)}
        </text>
        {hoverPt && <line x1={x(hoverPt.t)} x2={x(hoverPt.t)} y1={pad.t} y2={H - pad.b} className="pc-cursor" />}
        {hoverPt && <circle cx={x(hoverPt.t)} cy={y(hoverPt.price / base)} r={3.5} className="pc-dot" />}
      </svg>
      {hoverPt && (
        <div className="pc-tip mono" style={{ left: `${(x(hoverPt.t) / W) * 100}%` }}>
          <div>{dur(hoverPt.t - launchedAt)} after launch</div>
          <div className="up">{mult(hoverPt.price / base)} {e ? 'of the buy price' : 'of the price at two minutes'}</div>
        </div>
      )}
    </div>
  );
}

function TrailPath({ replay, g, rule, end }: { replay: Replay; g: { thin: Pt[]; x: (t: number) => number; y: (m: number) => number; base: number }; rule: Rule; end: number }) {
  const e = replay.entry!;
  const stop = replay.exit?.t ?? end;
  let peak = e.price;
  const seg: string[] = [];
  for (const p of g.thin) {
    if (p.t < e.t || p.t > stop) continue;
    if (p.price > peak) peak = p.price;
    seg.push(`${seg.length ? 'L' : 'M'}${g.x(p.t).toFixed(1)} ${g.y((peak * (1 - rule.trail)) / g.base).toFixed(1)}`);
  }
  if (seg.length < 2) return null;
  return <path d={seg.join('')} className="pc-trail" />;
}
