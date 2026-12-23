// Drives every page in one headless browser, desktop and mobile. One browser launch per run on purpose.
// Usage: node scripts/shots.mjs [baseUrl] [outDir]
// baseUrl may list several servers as tag=url,tag=url (for example the live feed and a mock one) to shoot them all in one launch.
// PW_CHROME points at a Chrome to use. DEMO_PASS is a Montra address or name that passes the rule.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const bases = (process.argv[2] || 'http://localhost:4174').split(',').map((x) => (x.includes('=') ? x.split('=') : ['', x]));
const outs = (process.argv[3] || 'C:/Users/LENOVO/dowser-launch/shots').split(',');
outs.forEach((o) => fs.mkdirSync(o, { recursive: true }));

const pages = ['/', '/vault', '/moves', '/demo', '/proof'];
const views = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, isMobile: false },
  { name: '390x844', viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 },
];
const issues = [];

const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
try {
  for (const [i, [tag, base]] of bases.entries()) {
    const out = outs[Math.min(i, outs.length - 1)];
    for (const v of views) {
      const ctx = await browser.newContext({ viewport: v.viewport, isMobile: v.isMobile, hasTouch: v.isMobile, deviceScaleFactor: v.deviceScaleFactor || 1 });
      const page = await ctx.newPage();
      page.on('console', (m) => m.type() === 'error' && issues.push(`${tag} ${v.name} console: ${m.text().slice(0, 200)}`));
      page.on('pageerror', (e) => issues.push(`${tag} ${v.name} pageerror: ${String(e).slice(0, 200)}`));
      for (const p of pages) {
        await page.goto(base + p, { waitUntil: 'networkidle' });
        await page.waitForTimeout(1200);
        const slug = (p === '/' ? 'home' : p.slice(1)) + `-${v.name}`;
        await page.screenshot({ path: path.join(out, `${slug}.png`) });
        if (p === '/demo' && tag !== 'mock') {
          for (const [name, q] of [['picked', ''], ['pass', process.env.DEMO_PASS || '0xadd241c920399853ffb55b06f299349e5ca6862e']]) {
            if (q) {
              await page.fill('.search input', q);
              await page.waitForTimeout(1800);
            }
            const first = page.locator('.pick-list button').first();
            if (!(await first.count())) {
              issues.push(`${tag} ${slug} ${name}: no coin listed`);
              continue;
            }
            await first.click();
            await page.waitForSelector('.demo-block', { timeout: 120000 }).catch(() => issues.push(`${tag} ${slug} ${name} demo never finished`));
            await page.waitForTimeout(1500);
            await page.locator('.demo-panel').scrollIntoViewIfNeeded();
            await page.screenshot({ path: path.join(out, `${slug}-${name}.png`) });
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForTimeout(300);
            await page.screenshot({ path: path.join(out, `${slug}-${name}-full.png`), fullPage: true });
          }
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        if (v.isMobile && p === '/') {
          await page.click('.burger');
          await page.waitForTimeout(300);
          await page.screenshot({ path: path.join(out, `menu-${v.name}.png`) });
          await page.click('.burger');
        }
        await page.screenshot({ path: path.join(out, `${slug}-full.png`), fullPage: true });
        // copy rules: no hyphen or dash between words in visible text
        const text = await page.evaluate(() => document.body.innerText);
        const bad = text.match(/[A-Za-z]\s?[-\u2013\u2014]\s?[A-Za-z]/g);
        if (bad) issues.push(`${tag} ${slug} dash in copy: ${[...new Set(bad)].slice(0, 8).join(' | ')}`);
        const overflow = await page.evaluate((w) => document.documentElement.scrollWidth > w + 1, v.viewport.width);
        if (overflow) issues.push(`${tag} ${slug} sideways overflow`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(issues.length ? issues.join('\n') : 'no issues');
