// DEV ONLY. A fake keeper feed for local screenshots of a busy vault. Never shipped, never real data.
// Usage: node fixtures/mock-feed.mjs [port]   then VITE_DATA_URL=http://localhost:<port>
import { createServer } from 'node:http';
const port = Number(process.argv[2] || 8787);
const A = (n) => '0x' + n.toString(16).padStart(40, '0');
const tx = (n) => '0x' + n.toString(16).padStart(64, 'a');
function state() {
  const now = Date.now();
  const pos = (i, sym, ageMin, m, peakM) => {
    const entryPrice = 0.0000021 * (i + 1);
    return { token: A(100 + i), symbol: sym, entryAt: now - ageMin * 60e3, entryPrice, price: entryPrice * m, peak: entryPrice * peakM, spendHype: 0.006, valueHype: 0.006 * m, mult: m, exitLine: entryPrice * peakM * 0.7, target: entryPrice * 5, floor: entryPrice * 0.5, endsAt: now - ageMin * 60e3 + 6 * 3600e3 };
  };
  const positions = [pos(0, 'MOCKA', 74, 1.84, 2.31), pos(1, 'MOCKB', 12, 0.93, 1.08), pos(2, 'MOCKC', 230, 1.21, 1.4)];
  return {
    generatedAt: now, mode: 'live', startedAt: now - 5 * 3600e3, chainId: 99901,
    contracts: { vault: '0xd0a2114F6A382d2150eC343470f6C4588029dA90', desk: '0x4aAd2aB6B28AA0160EF799ddADf7D28F23C1EAC2', lineage: '0xCd79E9bFD5BaFAF2e73b8C12F841713EDC9a3493', recorder: '0xc8466c84792542A1363fBdE264d0876e4c1D66a5' },
    round: 17, composite: A(999),
    vault: { supply: '30000', navHype: 0.0331, cashHype: 0.0106, idleHype: 0 },
    positions,
    recording: [{ token: A(300), symbol: 'MOCKR', launchedAt: now - 70e3, buyers: 19 }, { token: A(301), symbol: 'MOCKS', launchedAt: now - 52e3, buyers: 14 }],
    rule: { checkMs: 120000, buyers: 50, maxPx: 1.5, tp: 5, sl: 0.5, trail: 0.3, holdMs: 21600000 },
    counts: { launches: 1843, recorded: 96, checked: 96, passed: 7, bought: 7, sold: 4, since: now - 5 * 3600e3 },
  };
}
function rounds() {
  const now = Date.now();
  return [
    { round: 17, at: now - 12 * 60e3, kind: 'buy', token: A(101), symbol: 'MOCKB', hype: 0.006, tx: tx(17) },
    { round: 16, at: now - 40 * 60e3, kind: 'sell', token: A(200), symbol: 'MOCKX', hype: 0.0049, mult: 0.82, reason: 'trail', tx: tx(16) },
    { round: 15, at: now - 74 * 60e3, kind: 'buy', token: A(100), symbol: 'MOCKA', hype: 0.006, tx: tx(15) },
    { round: 14, at: now - 2 * 3600e3, kind: 'sell', token: A(201), symbol: 'MOCKY', hype: 0.0302, mult: 5.03, reason: 'target', tx: tx(14) },
    { round: 3, at: now - 4 * 3600e3, kind: 'trial sell', token: A(202), symbol: 'MOCKT', hype: 0.0058, mult: 0.98, reason: 'time', tx: tx(3) },
  ];
}
function checks() {
  const now = Date.now();
  const out = [];
  const syms = ['MOCKB', 'NOPE', 'PUMPED', 'QUIET', 'MOCKA', 'EARLY', 'GHOST', 'BUSY'];
  for (let i = 0; i < 18; i++) {
    const s = syms[i % syms.length];
    const pass = s.startsWith('MOCK');
    const buyers = pass ? 64 + i : s === 'PUMPED' ? 88 : 12 + (i * 7) % 36;
    const px = s === 'GHOST' ? null : pass ? 1.18 : s === 'PUMPED' ? 3.4 : 1.1 + (i % 4) * 0.2;
    out.push({ at: now - i * 9 * 60e3 - 20e3, token: A(500 + i), symbol: s + (i > 7 ? i : ''), buyers, px, pass, why: pass ? 'pass' : px === null ? 'no trades' : s === 'PUMPED' ? `already ${px.toFixed(2)}x` : `${buyers} buyers` });
  }
  return out;
}
createServer((req, res) => {
  const name = (req.url || '/').split('?')[0].replace(/^\//, '').replace(/\.json$/, '');
  const head = { 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'content-type': 'application/json' };
  const body = name === 'state' ? state() : name === 'rounds' ? rounds() : name === 'checks' ? checks() : undefined;
  if (!body) return res.writeHead(404, head).end('{}');
  res.writeHead(200, head).end(JSON.stringify(body));
}).listen(port, () => console.log('mock feed on', port));
