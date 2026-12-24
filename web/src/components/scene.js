// The hero scene: every new Montra launch drifts in, meets the two minute check, and almost all of them stop there.
// The few that pass go into the one token. Plain canvas, no libraries. All inputs are real feed data.

const THEMES = {
  night: {
    bg: '#050607',
    glow: true,
    base: '#15181b',
    ringInk: false,
    ink: '242,245,247',
    accent: '111,227,255',
    discRim: 'rgba(242,245,247,0.22)',
    shadow: null,
  },
  day: {
    bg: '#ffffff',
    glow: false,
    base: '#e9eaec',
    ringInk: true,
    ink: '11,12,14',
    accent: '0,168,98',
    discRim: 'rgba(11,12,14,0.14)',
    shadow: 'rgba(11,12,14,0.16)',
  },
  water: {
    bg: '#ffffff',
    glow: false,
    base: '#e8ecf8',
    ringInk: false,
    ink: '10,14,30',
    accent: '22,72,255',
    discRim: 'rgba(10,14,30,0.14)',
    shadow: 'rgba(10,20,80,0.18)',
  },
  deep: {
    bg: '#1648ff',
    glow: true,
    base: '#0f36cc',
    ringInk: false,
    ink: '255,255,255',
    accent: '255,255,255',
    discRim: 'rgba(255,255,255,0.5)',
    shadow: 'rgba(0,10,80,0.35)',
  },
};

const imgs = new Map();
function img(url) {
  if (!url) return null;
  let m = imgs.get(url);
  if (!m) {
    m = new Image();
    m.decoding = 'async';
    m.src = url;
    imgs.set(url, m);
  }
  return m.complete && m.naturalWidth > 0 ? m : null;
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ theme: 'night'|'day', font: string, get: () => {
 *   launches: { symbol: string, img?: string }[],
 *   held: { symbol: string, img?: string }[],
 *   lastPass: { symbol: string, img?: string, line: string } | null,
 *   ring: { top: string, mid: string, low: string },
 * }, at?: number, still?: boolean }} o
 */
export function mountScene(canvas, o) {
  const th = THEMES[o.theme] || THEMES.night;
  const ctx = canvas.getContext('2d');
  let W = 0,
    H = 0,
    dpr = 1,
    raf = 0,
    last = 0,
    clock = o.at != null ? o.at - 18 : 0,
    next = 0;
  const discs = [];
  const ticks = [];
  let passDisc = null;

  // Where the words above the picture end, so nothing is ever drawn over them.
  let floor = 0;

  const L = () => {
    const wide = W >= 860;
    const big = 23 * (wide ? 1 : 0.72); // the largest coin
    const top = floor ? floor + (wide ? 22 : 16) : 0;
    let R = wide ? Math.min(H * 0.27, W * 0.17) : Math.min(W * 0.27, H * 0.13);
    let y0 = H * 0.775;
    let spread = H * (wide ? 0.085 : 0.045);
    let gateH = H * (wide ? 0.13 : 0.07);
    let cy = H * (wide ? 0.69 : 0.765);
    if (top && wide && y0 - spread - big < top) {
      // A short screen: the stream takes the room left under the words.
      spread = clamp((H - 14 - top - 2 * big) / 2, 10, spread);
      y0 = top + big + spread;
      gateH = Math.min(gateH, spread + big - 26);
    }
    if (top && !wide && cy - R - 16 < top) {
      R = Math.min(R, (H - top - 44) / 2);
      cy = top + R + 16;
      y0 = cy + H * 0.01;
      gateH = Math.min(gateH, R - 28);
    }
    return wide
      ? { wide, y0, spread, gate: W * 0.565, gateH, cx: W * 0.84, cy, R }
      : { wide, y0, spread, gate: W * 0.36, gateH, cx: W * 0.7, cy, R };
  };

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    floor = o.floor ? o.floor() - r.top : 0;
  }

  function spawn(x) {
    const s = o.get();
    if (!s.launches.length) return;
    const tok = s.launches[next++ % s.launches.length];
    const depth = 0.25 + rnd() * 0.75;
    discs.push({ tok, lane: rnd() * 2 - 1, depth, x, speed: 16 + depth * 30, phase: rnd() * 6.28, state: 'flow', t: 0 });
  }

  let filled = false;
  function step(dt) {
    clock += dt;
    const g = L();
    if (!filled && o.get().launches.length) {
      // Start mid flow, never on an empty screen.
      filled = true;
      for (let i = 0; i < (g.wide ? 26 : 12); i++) spawn(-40 + rnd() * (g.gate + 30));
    }
    const want = g.wide ? 30 : 14;
    const flowing = discs.filter((d) => d.state === 'flow').length;
    if (flowing < want && rnd() < dt * 1.6) spawn(-40);
    for (const d of discs) {
      if (d.state === 'flow') {
        d.x += d.speed * dt;
        if (d.x >= g.gate - 6) {
          d.state = 'fail';
          d.t = 0;
          ticks.push({ y: yOf(d, g), t: 0 });
        }
      } else if (d.state === 'fail') {
        d.t += dt / 1.3;
        d.x += d.speed * 0.25 * dt * (1 - d.t);
      }
    }
    for (let i = discs.length - 1; i >= 0; i--) if (discs[i].state === 'fail' && discs[i].t >= 1) discs.splice(i, 1);
    for (const k of ticks) k.t += dt / 0.9;
    for (let i = ticks.length - 1; i >= 0; i--) if (ticks[i].t >= 1) ticks.splice(i, 1);

    // The last launch that really passed plays through the gate on a loop.
    const s = o.get();
    const cyc = ((clock % 12) + 12) % 12;
    if (s.lastPass && !s.held.length) {
      if (!passDisc && cyc >= 0.5 && cyc < 1.5) passDisc = { tok: s.lastPass, t0: clock - 1.5 };
      if (passDisc && clock - passDisc.t0 > 11) passDisc = null;
    } else passDisc = null;
  }

  const yOf = (d, g) => g.y0 + d.lane * g.spread + Math.sin(d.phase + d.x * 0.008) * 9 * d.depth;

  function disc(tok, x, y, r, a, glow) {
    if (a <= 0.01 || r < 1) return;
    ctx.save();
    ctx.globalAlpha = a;
    if (glow) {
      const gg = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.6);
      gg.addColorStop(0, `rgba(${th.accent},${0.5 * glow})`);
      gg.addColorStop(1, `rgba(${th.accent},0)`);
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.6, 0, 6.2832);
      ctx.fill();
    }
    if (th.shadow && r > 8) {
      ctx.shadowColor = th.shadow;
      ctx.shadowBlur = r * 0.9;
      ctx.shadowOffsetY = r * 0.35;
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.2832);
    ctx.fillStyle = th.base;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    const im = img(tok.img);
    if (im) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(im, x - r, y - r, r * 2, r * 2);
      ctx.restore();
    } else if (r > 9) {
      ctx.fillStyle = `rgba(${th.ink},0.55)`;
      ctx.font = `600 ${Math.round(r * 0.9)}px ${o.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((tok.symbol || '?').slice(0, 1).toUpperCase(), x, y + 1);
    }
    ctx.lineWidth = glow ? 1.6 : 1;
    ctx.strokeStyle = glow ? `rgba(${th.accent},0.95)` : th.discRim;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.2832);
    ctx.stroke();
    ctx.restore();
  }

  function label(text, x, y, size, alpha, align = 'center', weight = 500, track = 0) {
    ctx.save();
    ctx.font = `${weight} ${size}px ${o.font}`;
    ctx.fillStyle = `rgba(${th.ink},${alpha})`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (track && 'letterSpacing' in ctx) ctx.letterSpacing = `${track}px`;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function draw() {
    const g = L();
    const s = o.get();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Light gathers behind the token only.
    const halo = ctx.createRadialGradient(g.cx, g.cy, g.R * 0.2, g.cx, g.cy, g.R * 2.3);
    halo.addColorStop(0, `rgba(${th.accent},${th.glow ? 0.16 : 0.1})`);
    halo.addColorStop(1, `rgba(${th.accent},0)`);
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);

    // The stream.
    const scale = g.wide ? 1 : 0.72;
    const sorted = discs.slice().sort((a, b) => a.depth - b.depth);
    for (const d of sorted) {
      const y = yOf(d, g);
      const r = (6 + d.depth * 17) * scale;
      const fadeIn = clamp((d.x + 40) / 160, 0, 1);
      const near = clamp(1 - (g.gate - d.x) / (W * 0.5), 0, 1);
      let a = (0.3 + d.depth * 0.7) * fadeIn * (0.6 + near * 0.4);
      if (d.state === 'fail') {
        const t = ease(d.t);
        disc(d.tok, d.x, y + t * 46, r * (1 - t * 0.45), a * (1 - t), 0);
      } else disc(d.tok, d.x, y, r, a, 0);
    }

    // The two minute check: one line of light.
    const top = g.y0 - g.gateH,
      bot = g.y0 + g.gateH;
    const lg = ctx.createLinearGradient(0, top, 0, bot);
    lg.addColorStop(0, `rgba(${th.ink},0)`);
    lg.addColorStop(0.2, `rgba(${th.ink},0.85)`);
    lg.addColorStop(0.8, `rgba(${th.ink},0.85)`);
    lg.addColorStop(1, `rgba(${th.ink},0)`);
    if (th.glow) {
      ctx.save();
      ctx.shadowColor = `rgba(${th.accent},0.9)`;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(g.gate, top);
      ctx.lineTo(g.gate, bot);
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = lg;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(g.gate, top);
    ctx.lineTo(g.gate, bot);
    ctx.stroke();
    for (const k of ticks) {
      const a = (1 - k.t) * 0.7;
      const w = 5 + k.t * 16;
      ctx.strokeStyle = `rgba(${th.ink},${a})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(g.gate - w, k.y);
      ctx.lineTo(g.gate + w, k.y);
      ctx.stroke();
    }
    label('TWO MINUTE CHECK', g.wide ? g.gate : g.gate + 8, top - 16, g.wide ? 11 : 10, 0.5, g.wide ? 'center' : 'right', 600, 1.6);

    // The token.
    ctx.save();
    const fill = ctx.createRadialGradient(g.cx, g.cy - g.R * 0.3, g.R * 0.1, g.cx, g.cy, g.R);
    if (th.glow) {
      fill.addColorStop(0, `rgba(${th.accent},0.10)`);
      fill.addColorStop(1, `rgba(${th.accent},0.02)`);
    } else {
      fill.addColorStop(0, 'rgba(255,255,255,1)');
      fill.addColorStop(1, 'rgba(244,245,246,1)');
    }
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, g.R, 0, 6.2832);
    ctx.fillStyle = fill;
    if (!th.glow) {
      ctx.shadowColor = th.ringInk ? 'rgba(11,12,14,0.12)' : `rgba(${th.accent},0.22)`;
      ctx.shadowBlur = 60;
      ctx.shadowOffsetY = 24;
    }
    ctx.fill();
    ctx.shadowColor = 'transparent';
    const breathe = 0.75 + Math.sin(clock * 1.1) * 0.25;
    if (th.glow) {
      ctx.shadowColor = `rgba(${th.accent},${0.8 * breathe})`;
      ctx.shadowBlur = 34;
    }
    ctx.lineWidth = th.glow ? 1.6 : 2;
    ctx.strokeStyle = th.ringInk ? `rgba(${th.ink},0.92)` : `rgba(${th.accent},0.95)`;
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, g.R, 0, 6.2832);
    ctx.stroke();
    ctx.restore();
    // A second, fainter ring turning slowly: the next composite forming.
    ctx.save();
    ctx.strokeStyle = `rgba(${th.ringInk ? th.ink : th.accent},0.3)`;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 9]);
    ctx.lineDashOffset = -clock * 6;
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, g.R + 14, 0, 6.2832);
    ctx.stroke();
    ctx.restore();

    // What it holds.
    const held = s.held.slice(0, 5);
    let showing = held.length;
    const slotR = g.R * 0.21;
    held.forEach((tok, i) => {
      const a = -Math.PI / 2 + (i * 6.2832) / Math.max(held.length, 1) + clock * 0.12;
      disc(tok, g.cx + Math.cos(a) * g.R * 0.56, g.cy + Math.sin(a) * g.R * 0.56, slotR, 1, 0.5);
    });
    let tag = null;
    if (passDisc) {
      const t = clock - passDisc.t0;
      const sy = g.y0 - g.spread * 0.2;
      const hx = g.cx - g.R * 0.02,
        hy = g.cy + g.R * 0.36;
      let x, y, r, a, glow;
      const r0 = 23 * scale;
      if (t < 4) {
        // Approaching with the rest.
        x = g.gate - (4 - t) * 44;
        y = sy;
        r = r0;
        a = clamp((t - 1.5) / 0.8, 0, 1);
        glow = 0;
      } else if (t < 4.7) {
        // Held at the line while it is judged.
        x = g.gate;
        y = sy;
        r = r0 * (1 + (t - 4) * 0.25);
        a = 1;
        glow = (t - 4) / 0.7;
      } else if (t < 6.6) {
        const k = ease((t - 4.7) / 1.9);
        const mx = (g.gate + hx) / 2,
          my = Math.min(sy, hy) - g.R * 0.35;
        x = (1 - k) * (1 - k) * g.gate + 2 * (1 - k) * k * mx + k * k * hx;
        y = (1 - k) * (1 - k) * sy + 2 * (1 - k) * k * my + k * k * hy;
        r = r0 * 1.17 + (slotR * 1.15 - r0 * 1.17) * k;
        a = 1;
        glow = 1;
      } else {
        x = hx;
        y = hy + Math.sin((t - 6.6) * 1.4) * 3;
        r = slotR * 1.15;
        a = clamp((11 - t) / 0.9, 0, 1);
        glow = 0.7;
      }
      disc(passDisc.tok, x, y, r, a, glow);
      if (t > 4.2 && a > 0.05) tag = { x, y: y + r + 18, a: clamp((t - 4.2) / 0.5, 0, 1) * a, text: passDisc.tok.line };
      if (t >= 6.6) showing = 1;
    }
    // Words inside the token.
    const ty = showing ? g.cy - g.R * 0.3 : g.cy;
    label(s.ring.top, g.cx, ty - g.R * 0.2, Math.max(10, g.R * 0.062), 0.55, 'center', 600, 2);
    label(s.ring.mid, g.cx, ty, Math.max(18, g.R * 0.2), 0.96, 'center', 520, -0.5);
    if (!showing) label(s.ring.low, g.cx, ty + g.R * 0.2, Math.max(11, g.R * 0.07), 0.55, 'center', 500);
    if (tag) {
      const size = g.wide ? 12.5 : 11;
      ctx.font = `560 ${size}px ${o.font}`;
      const half = ctx.measureText(tag.text).width / 2 + 10;
      label(tag.text, clamp(tag.x, half, W - half), tag.y, size, 0.85 * tag.a, 'center', 560);
    }
  }

  function frame(ts) {
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016);
    last = ts;
    step(dt);
    draw();
    raf = requestAnimationFrame(frame);
  }

  resize();
  for (let i = 0; i < 540; i++) step(1 / 30);
  const ro = new ResizeObserver(() => {
    resize();
    draw();
  });
  ro.observe(canvas);
  if (o.still || window.matchMedia('(prefers-reduced-motion: reduce)').matches) draw();
  else raf = requestAnimationFrame(frame);
  return {
    redraw: draw,
    stop() {
      cancelAnimationFrame(raf);
      ro.disconnect();
    },
  };
}
