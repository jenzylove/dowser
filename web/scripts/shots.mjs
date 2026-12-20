// Drives every page in one headless browser, dark and light, desktop and mobile.
// One browser launch per run on purpose. Usage: node scripts/shots.mjs [baseUrl] [outDir] [pages]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || 'http://localhost:5173';
const out = process.argv[3] || 'C:/Users/LENOVO/dowser-launch/shots';
const pick = process.env.PAGES || process.argv[4];
const only = pick ? pick.split(',') : null;
fs.mkdirSync(out, { recursive: true });

const pages = ['/', '/basket', '/moves', '/proof', '/demo'].filter((p) => !only || only.includes(p));
const views = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, isMobile: false },
  { name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 },
];
const themes = ['night', 'day'];
const issues = [];

const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
try {
  for (const theme of themes) {
    for (const v of views) {
      const ctx = await browser.newContext({ viewport: v.viewport, isMobile: v.isMobile, hasTouch: v.isMobile, deviceScaleFactor: v.deviceScaleFactor || 1 });
      await ctx.addInitScript((t) => localStorage.setItem('dowser-theme', t), theme);
      const page = await ctx.newPage();
      page.on('console', (m) => m.type() === 'error' && issues.push(`${theme} ${v.name} console: ${m.text().slice(0, 200)}`));
      page.on('pageerror', (e) => issues.push(`${theme} ${v.name} pageerror: ${String(e).slice(0, 200)}`));
      for (const p of pages) {
        await page.goto(base + p, { waitUntil: 'networkidle' });
        await page.waitForTimeout(1200);
        const slug = (p === '/' ? 'home' : p.slice(1)) + `-${theme}-${v.name}`;
        await page.screenshot({ path: path.join(out, `${slug}-top.png`) });
        if (p === '/demo') {
          await page.fill('input', 'EQTR');
          await page.waitForTimeout(1500);
          await page.locator('.pick-list button').first().click();
          await page.waitForTimeout(2000);
          await page.screenshot({ path: path.join(out, `${slug}-picked.png`) });
        }
        // scroll so every reveal fires, then take the full page
        const h = await page.evaluate(() => document.body.scrollHeight);
        for (let y = 0; y < h; y += Math.round(v.viewport.height * 0.7)) {
          await page.evaluate((yy) => window.scrollTo(0, yy), y);
          await page.waitForTimeout(250);
        }
        await page.waitForTimeout(2600);
        await page.screenshot({ path: path.join(out, `${slug}-full.png`), fullPage: true });
        // copy rules: no hyphen or dash between words in visible text
        const text = await page.evaluate(() => document.body.innerText);
        const bad = text.match(/[A-Za-z]\s?[-\u2013\u2014]\s?[A-Za-z]/g);
        if (bad) issues.push(`${slug} dash in copy: ${[...new Set(bad)].slice(0, 8).join(' | ')}`);
        const overflow = await page.evaluate((w) => document.documentElement.scrollWidth > w + 1, v.viewport.width);
        if (overflow) issues.push(`${slug} sideways overflow`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(issues.length ? issues.join('\n') : 'no issues');
