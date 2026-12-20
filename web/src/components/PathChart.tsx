import { useEffect, useMemo, useRef, useState } from 'react';
import { mult, when } from '../lib/format';

export interface Series { key: string; label: string; path: [number, number][]; tone: 'water' | 'ink' | 'dust' }

// Value paths on a log scale, so a run up and a run down read the same size.
export default function PathChart({ series, height = 360, compact = false }: { series: Series[]; height?: number; compact?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(800);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const narrow = W < 560;
  const pad = compact ? { l: 4, r: 64, t: 14, b: 14 } : { l: narrow ? 44 : 56, r: narrow ? 70 : 150, t: 20, b: 20 };
  const [hx, setHx] = useState<number | null>(null);
  const g = useMemo(() => {
    const all = series.flatMap((s) => s.path).filter(([, v]) => v > 0);
    if (!all.length) return null;
    const t0 = Math.min(...all.map((p) => p[0]));
    const t1 = Math.max(...all.map((p) => p[0]));
    const lo = Math.log10(Math.min(...all.map((p) => p[1]), 0.9));
    const hi = Math.log10(Math.max(...all.map((p) => p[1]), 1.2));
    const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo || 1)) * (H - pad.t - pad.b);
    const ticks: number[] = [];
    for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const m of [1, 3]) {
      const v = m * 10 ** e;
      if (Math.log10(v) >= lo && Math.log10(v) <= hi) ticks.push(v);
    }
    return { t0, t1, x, y, ticks };
  }, [series, W, H, pad.l, pad.r, pad.t, pad.b]);
  if (!g) return null;
  const d = (p: [number, number][]) => p.filter(([, v]) => v > 0).map(([t, v], i) => `${i ? 'L' : 'M'}${g.x(t).toFixed(1)} ${g.y(v).toFixed(1)}`).join('');
  const hoverT = hx === null ? null : g.t0 + ((hx - pad.l) / (W - pad.l - pad.r)) * (g.t1 - g.t0);
  const at = (p: [number, number][], t: number) => {
    let best = p[0];
    for (const q of p) if (q[0] <= t) best = q;
    return best;
  };
  return (
    <div className="pathchart" ref={box}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label="Value paths of Dowser and the baselines"
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W;
          setHx(x >= pad.l && x <= W - pad.r ? x : null);
        }}
        onMouseLeave={() => setHx(null)}
      >
        {!compact &&
          g.ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={g.y(v)} y2={g.y(v)} className={`pc-grid${v === 1 ? ' pc-one' : ''}`} />
              <text x={pad.l - 10} y={g.y(v) + 4} textAnchor="end" className="pc-tick">
                {v >= 1 ? `${v.toLocaleString('en-US')}x` : `${v}x`}
              </text>
            </g>
          ))}
        {compact && <line x1={pad.l} x2={W - pad.r} y1={g.y(1)} y2={g.y(1)} className="pc-grid pc-one" />}
        {series.map((s) => (
          <path key={s.key} d={d(s.path)} className={`pc-line pc-${s.tone}`} vectorEffect="non-scaling-stroke" />
        ))}
        {series.map((s) => {
          const last = s.path[s.path.length - 1];
          return (
            <text key={s.key} x={W - pad.r + 8} y={g.y(last[1]) + 4} className={`pc-end pc-end-${s.tone}`}>
              {compact || narrow ? mult(last[1]) : `${s.label} ${mult(last[1])}`}
            </text>
          );
        })}
        {hx !== null && <line x1={hx} x2={hx} y1={pad.t} y2={H - pad.b} className="pc-cursor" />}
      </svg>
      {hoverT !== null && !compact && (
        <div className="pc-tip mono" style={{ left: `${(hx! / W) * 100}%` }}>
          <div>{when(hoverT)}</div>
          {series.map((s) => (
            <div key={s.key} className={`pc-tip-${s.tone}`}>
              {s.label} {mult(at(s.path, hoverT)[1])}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
