// Renders the Dowser brand kit: mark, logo lockups, X avatar and X banner, as SVG and PNG.
// Usage: node scripts/brand.mjs [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || 'C:/Users/LENOVO/dowser-launch/brand';
fs.mkdirSync(out, { recursive: true });
const font = (p) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(here, '..', 'node_modules', p)).toString('base64');
const FRAUNCES = font('@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2');
const MONO = font('@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2');

const C = { soil: '#0f0c09', ink: '#ede4d1', dim: '#8f836e', water: '#72f5da', day: '#efe5cf', dayInk: '#241a10', dayWater: '#0a8c76' };

// The mark: a forked hazel rod held at both handles, tapering to a point that dips into the ripples it found.
// Each arm is a filled taper along a curve, so the rod is thick in the hand and sharp at the water. 512 grid.
function taper(p0, p1, p2, p3, w0, w1, n = 48) {
  const at = (t) => {
    const u = 1 - t;
    return [
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ];
  };
  const L = [], R = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, [x, y] = at(t), [x2, y2] = at(Math.min(1, t + 0.01)), [x1, y1] = at(Math.max(0, t - 0.01));
    let dx = x2 - x1, dy = y2 - y1;
    const m = Math.hypot(dx, dy) || 1;
    const w = (w0 + (w1 - w0) * Math.pow(t, 0.8)) / 2;
    L.push([x - (dy / m) * w, y + (dx / m) * w]);
    R.push([x + (dy / m) * w, y - (dx / m) * w]);
  }
  const f = (q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
  const end = at(1);
  return `M${L.map(f).join(' L')} A${(w1 / 2).toFixed(1)} ${(w1 / 2).toFixed(1)} 0 0 0 ${f(R[n])} L${R.reverse().map(f).join(' L')} Z`;
}

function mark({ ink = C.ink, water = C.water, size = 512, bg = null, pad = 0 } = {}) {
  const s = 512 + pad * 2;
  const tip = [256, 236];
  const left = taper(tip, [222, 180], [150, 128], [92, 70], 26, 46);
  const right = taper(tip, [290, 180], [362, 128], [420, 70], 26, 46);
  const stem = taper([256, 368], [256, 330], [256, 280], tip, 2, 28);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${s} ${s}" width="${size}" height="${size}">
${bg ? `<rect x="${-pad}" y="${-pad}" width="${s}" height="${s}" fill="${bg}"/>` : ''}
<path d="${left}" fill="${ink}"/><path d="${right}" fill="${ink}"/><path d="${stem}" fill="${ink}"/>
<circle cx="256" cy="236" r="16" fill="${ink}"/>
<g fill="none">
  <ellipse cx="256" cy="420" rx="200" ry="40" stroke="${water}" stroke-width="10" opacity="0.32"/>
  <ellipse cx="256" cy="420" rx="128" ry="26" stroke="${water}" stroke-width="14" opacity="0.66"/>
</g>
<ellipse cx="256" cy="420" rx="56" ry="11" fill="${water}"/>
</svg>`;
}

const css = `
@font-face { font-family: F; src: url(${FRAUNCES}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: M; src: url(${MONO}) format('woff2'); font-weight: 500; }
html, body { margin: 0; padding: 0; background: transparent; }
.word { font-family: F; font-weight: 620; font-variation-settings: 'opsz' 144, 'SOFT' 40, 'WONK' 0; letter-spacing: -0.025em; line-height: 1; }
.mono { font-family: M; font-weight: 500; letter-spacing: 0.06em; text-transform: uppercase; }
`;

function lockup({ ink, water, bg, w, h }) {
  return `<div style="width:${w}px;height:${h}px;background:${bg || 'transparent'};display:flex;align-items:center;justify-content:center;gap:${h * 0.16}px">
  <div style="width:${h * 0.72}px;height:${h * 0.72}px">${mark({ ink, water, size: h * 0.72 })}</div>
  <div class="word" style="color:${ink};font-size:${h * 0.56}px;margin-top:-${h * 0.06}px">Dowser</div></div>`;
}

// contour lines: rings around the spring, bent a little, like a survey map
function contours(cx, cy, n, color) {
  let d = '';
  for (let i = 1; i <= n; i++) {
    const rx = 70 * i, ry = 26 * i + i * i * 1.2;
    const pts = [];
    for (let a = 0; a <= 360; a += 6) {
      const t = (a * Math.PI) / 180;
      const wob = 1 + 0.045 * Math.sin(3 * t + i * 0.7) + 0.03 * Math.cos(5 * t - i);
      pts.push(`${(cx + rx * wob * Math.cos(t)).toFixed(1)},${(cy + ry * wob * Math.sin(t)).toFixed(1)}`);
    }
    d += `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="${i % 4 === 0 ? 1.6 : 0.9}" opacity="${(0.55 - i * 0.03).toFixed(2)}"/>`;
  }
  return d;
}

const banner = `<div style="width:1500px;height:500px;background:${C.soil};position:relative;overflow:hidden">
<svg width="1500" height="500" style="position:absolute;inset:0">${contours(1255, 320, 16, C.dim)}
  <ellipse cx="1255" cy="320" rx="64" ry="16" fill="${C.water}" opacity="0.9"/>
  <ellipse cx="1255" cy="320" rx="150" ry="36" fill="none" stroke="${C.water}" stroke-width="5" opacity="0.5"/>
</svg>
<div style="position:absolute;left:440px;top:140px">
  <div class="word" style="color:${C.ink};font-size:132px">Dowser</div>
  <div class="word" style="color:${C.ink};opacity:.82;font-size:34px;font-weight:420;letter-spacing:-0.01em;margin-top:22px">Buys what Montra runs on, two minutes in.<br/>Sells before it dies.</div>
  <div class="mono" style="color:${C.water};font-size:15px;margin-top:26px">One token &nbsp;·&nbsp; Live on Elysium &nbsp;·&nbsp; Every move on chain</div>
</div></div>`;

const avatar = `<div style="width:400px;height:400px;background:${C.soil};display:flex;align-items:center;justify-content:center">
<div style="width:250px;height:250px;margin-top:-6px">${mark({ size: 250 })}</div></div>`;

const shots = [
  ['x-avatar', 400, 400, avatar],
  ['x-banner', 1500, 500, banner],
  ['logo-night', 1200, 400, lockup({ ink: C.ink, water: C.water, bg: C.soil, w: 1200, h: 400 })],
  ['logo-day', 1200, 400, lockup({ ink: C.dayInk, water: C.dayWater, bg: C.day, w: 1200, h: 400 })],
  ['mark-night', 512, 512, `<div style="background:${C.soil}">${mark({ size: 512, pad: 60 })}</div>`],
  ['mark-transparent', 512, 512, mark({ size: 512, pad: 40 })],
];

fs.writeFileSync(path.join(out, 'mark.svg'), mark({ pad: 40 }));
fs.writeFileSync(path.join(out, 'mark-day.svg'), mark({ ink: C.dayInk, water: C.dayWater, pad: 40 }));
fs.writeFileSync(path.join(out, 'favicon.svg'), mark({ bg: C.soil, pad: 70, size: 32 }));

const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, w, h, html] of shots) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>${css}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(out, `${name}.png`), omitBackground: name.includes('transparent') });
}
await browser.close();
console.log('brand kit in', out);
