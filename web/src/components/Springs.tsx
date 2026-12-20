import { contours } from 'd3-contour';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pct } from '../lib/format';

export type SpringKind = 'core' | 'rising' | 'watch' | 'dust' | 'new';

export interface Spring {
  id: string;
  symbol: string;
  weight: number; // 0..1, 0 for watch and dust
  kind: SpringKind;
  buyers?: number; // fresh buyers drive the ripple
  note?: string; // reason sentence for the hover
}

interface Region { x0: number; x1: number; y0: number; y1: number }

interface Props {
  springs: Spring[];
  region?: Region; // where springs may sit, as fractions of the box
  mobileRegion?: Region;
  labels?: boolean;
  scan?: boolean;
  seed?: string;
  className?: string;
  onPick?: (id: string) => void;
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Placed extends Spring { x: number; y: number; r: number }

function place(springs: Spring[], W: number, H: number, reg: Region, small: boolean): Placed[] {
  const maxW = Math.max(0.01, ...springs.map((s) => s.weight));
  const unit = Math.min(W, H) * (small ? 0.075 : 0.085);
  const order = [...springs].sort((a, b) => b.weight - a.weight);
  const out: Placed[] = [];
  for (const s of order) {
    const r =
      s.kind === 'watch' ? unit * 0.18 : s.kind === 'dust' ? unit * 0.42 : Math.max(unit * 0.22, unit * Math.sqrt(s.weight / maxW));
    const rand = rng(hash(s.id));
    let best = { x: 0, y: 0, d: -1 };
    for (let k = 0; k < 40; k++) {
      const x = (reg.x0 + (reg.x1 - reg.x0) * rand()) * W;
      const y = (reg.y0 + (reg.y1 - reg.y0) * rand()) * H;
      let d = Infinity;
      for (const o of out) d = Math.min(d, Math.hypot(o.x - x, o.y - y) - o.r - r);
      // keep a margin from the box edge
      d = Math.min(d, x - r - 8, W - x - r - 60, y - r - 8, H - y - r - 8);
      if (d > best.d) best = { x, y, d };
      if (d > unit * 0.9) break;
    }
    out.push({ ...s, x: best.x, y: best.y, r });
  }
  return out;
}

export default function Springs({ springs, region, mobileRegion, labels = true, scan = true, seed = 'dowser', className = '', onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const [theme, setTheme] = useState(0);

  // Reread colours when the theme flips.
  useEffect(() => {
    const mo = new MutationObserver(() => setTheme((t) => t + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setSize((p) => (Math.abs(p.w - width) < 1 && Math.abs(p.h - height) < 1 ? p : { w: width, h: height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const small = size.w < 700;
  const reg = (small ? mobileRegion : region) || region || { x0: 0.08, x1: 0.92, y0: 0.1, y1: 0.9 };
  const key = springs.map((s) => s.id + s.weight).join('|');
  const placed = useMemo(
    () => (size.w ? place(springs, size.w, size.h, reg, small) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, size.w, size.h, small, reg.x0, reg.x1, reg.y0, reg.y1],
  );

  // Contour field: soft noise ground with a well under every spring.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !size.w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const ctx = cv.getContext('2d')!;
    const cell = small ? 7 : 9;
    const gw = Math.ceil(size.w / cell) + 1;
    const gh = Math.ceil(size.h / cell) + 1;
    const rand = rng(hash(seed));
    const waves = Array.from({ length: 5 }, (_, i) => ({
      fx: (0.6 + rand() * 1.8) / (220 + i * 90),
      fy: (0.6 + rand() * 1.8) / (220 + i * 90),
      p: rand() * Math.PI * 2,
      a: 1 / (1 + i * 0.6),
      s: (rand() - 0.5) * 0.00012,
    }));
    const wells = placed
      .filter((p) => p.kind !== 'watch')
      .map((p) => ({ x: p.x, y: p.y, d: p.kind === 'dust' ? -0.5 : 1.6 + p.r / 40, s: p.r * (p.kind === 'dust' ? 1.1 : 1.9) }));
    const values = new Float64Array(gw * gh);
    const css = getComputedStyle(box.current!);
    const line = css.getPropertyValue('--line').trim() || 'rgba(236,227,208,0.1)';
    const lineStrong = css.getPropertyValue('--line-strong').trim() || 'rgba(236,227,208,0.2)';
    const water = css.getPropertyValue('--water-rgb').trim() || '111,247,220';
    const N = 22;
    const motion = !reduced();

    const draw = (t: number) => {
      for (let j = 0; j < gh; j++) {
        for (let i = 0; i < gw; i++) {
          const x = i * cell;
          const y = j * cell;
          let v = 0;
          for (const w of waves) v += w.a * Math.sin(x * w.fx + y * w.fy * 0.7 + w.p + t * w.s) * Math.cos(y * w.fy - x * w.fx * 0.3 + w.p * 0.5);
          for (const k of wells) {
            const dx = x - k.x;
            const dy = y - k.y;
            v -= k.d * Math.exp(-(dx * dx + dy * dy) / (2 * k.s * k.s));
          }
          values[j * gw + i] = v;
        }
      }
      let lo = Infinity;
      let hi = -Infinity;
      for (const v of values) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const th = Array.from({ length: N }, (_, k) => lo + ((hi - lo) * (k + 0.5)) / N);
      const polys = contours().size([gw, gh]).thresholds(th)(Array.from(values));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      ctx.lineJoin = 'round';
      polys.forEach((mp, k) => {
        const deep = k < 5;
        ctx.beginPath();
        for (const poly of mp.coordinates) {
          for (const ring of poly) {
            ring.forEach(([x, y], n) => {
              const px = x * cell;
              const py = y * cell;
              if (n === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.closePath();
          }
        }
        if (deep) {
          ctx.strokeStyle = `rgba(${water},${0.5 - k * 0.08})`;
          ctx.lineWidth = k === 0 ? 1.4 : 1;
        } else {
          // every fifth line is an index contour, like a survey sheet
          ctx.strokeStyle = k % 5 === 0 ? lineStrong : line;
          ctx.lineWidth = k % 5 === 0 ? 1.1 : 0.7;
        }
        ctx.stroke();
      });
    };

    let raf = 0;
    let visible = true;
    let last = 0;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(cv);
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || now - last < 90) return;
      last = now;
      draw(now);
    };
    draw(0);
    if (motion) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [placed, size.w, size.h, small, seed, theme]);

  const sweep = 11;
  const hov = placed.find((p) => p.id === hover);

  return (
    <div ref={box} className={`springs ${className}`} onMouseLeave={() => setHover(null)}>
      <canvas ref={canvas} className="springs-canvas" style={{ width: size.w, height: size.h }} aria-hidden />
      {scan && size.w > 0 && <div className="springs-scan" style={{ animationDuration: `${sweep}s` }} aria-hidden />}
      <svg className="springs-svg" width={size.w} height={size.h} role="img" aria-label="Map of the coins in the basket">
        <defs>
          <radialGradient id="spring-glow">
            <stop offset="0%" stopColor="rgb(var(--water-rgb))" stopOpacity="0.55" />
            <stop offset="45%" stopColor="rgb(var(--water-rgb))" stopOpacity="0.16" />
            <stop offset="100%" stopColor="rgb(var(--water-rgb))" stopOpacity="0" />
          </radialGradient>
        </defs>
        {placed.map((p) => {
          const delay = size.w ? (p.x / size.w) * sweep : 0;
          const ripple = Math.max(1.6, 6 - Math.log10(1 + (p.buyers || 0)) * 1.6);
          const showLabel = labels && (!small || p.weight >= 0.06 || p.kind === 'new');
          const focus = () => setHover(p.id);
          const common = {
            className: `spring spring-${p.kind}${hover === p.id ? ' is-hover' : ''}`,
            transform: `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`,
            onMouseEnter: focus,
            onFocus: focus,
            onClick: () => (onPick ? onPick(p.id) : focus()),
            tabIndex: 0,
            role: 'button',
            'aria-label': `${p.symbol}${p.weight ? `, ${pct(p.weight)} of the basket` : ''}`,
          };
          if (p.kind === 'watch') {
            return (
              <g key={p.id} {...common}>
                <circle r={14} className="hit" />
                <path d="M-7 0H7M0 -7V7" className="mark" />
                <circle r={3.5} className="mark-ring" />
                {showLabel && (
                  <text x={10} y={-8} className="lbl lbl-dim">
                    {p.symbol}
                  </text>
                )}
              </g>
            );
          }
          if (p.kind === 'dust') {
            const rand = rng(hash(p.id + 'dust'));
            const grains = Array.from({ length: 26 }, () => {
              const a = rand() * Math.PI * 2;
              const d = Math.sqrt(rand()) * p.r;
              return [Math.cos(a) * d, Math.sin(a) * d, 0.6 + rand() * 1.4] as const;
            });
            return (
              <g key={p.id} {...common}>
                <circle r={p.r} className="hit" />
                <circle r={p.r * 0.7} className="dust-ring" />
                {grains.map(([x, y, r], i) => (
                  <circle key={i} cx={x} cy={y} r={r} className="grain" style={{ animationDelay: `${(i % 7) * 0.4}s` }} />
                ))}
                {showLabel && (
                  <text x={p.r + 6} y={4} className="lbl lbl-dust">
                    {p.symbol}
                  </text>
                )}
              </g>
            );
          }
          return (
            <g key={p.id} {...common}>
              <circle r={p.r * 2.1} fill="url(#spring-glow)" className="glow" style={{ animationDelay: `${delay}s`, animationDuration: `${sweep}s` }} />
              {[0, 1, 2].map((k) => (
                <circle
                  key={k}
                  r={p.r}
                  className="ripple"
                  style={{ animationDuration: `${ripple}s`, animationDelay: `${(k * ripple) / 3}s` }}
                />
              ))}
              {p.kind === 'rising' && <circle r={p.r * 1.35} className="rising-ring" />}
              {p.kind === 'new' && <circle r={p.r} className="burst" />}
              <circle r={Math.max(2.5, p.r * 0.16)} className="core" />
              {showLabel && (
                <g className="lbl-g" transform={`translate(${p.r * 0.72 + 6},${-p.r * 0.72 - 4})`}>
                  <line x1={-6} y1={6} x2={0} y2={0} className="leader" />
                  <text x={3} y={-2} className="lbl">
                    {p.symbol}
                  </text>
                  {p.weight > 0 && (
                    <text x={3} y={11} className="lbl lbl-w">
                      {pct(p.weight, p.weight < 0.1 ? 1 : 0)}
                    </text>
                  )}
                </g>
              )}
            </g>
          );
        })}
      </svg>
      {hov && hov.note && (
        <div
          className="springs-tip"
          style={{
            left: Math.min(size.w - 270, Math.max(8, hov.x + hov.r + 12)),
            top: Math.min(size.h - 110, Math.max(8, hov.y - 20)),
          }}
        >
          <strong>{hov.symbol}</strong>
          {hov.weight > 0 && <span className="mono"> {pct(hov.weight, 1)}</span>}
          <p>{hov.note}</p>
        </div>
      )}
    </div>
  );
}
