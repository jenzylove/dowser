// Who bought a coin in its first two minutes. Shown for information only: Dowser's buy rule does not use it.
// Everything is read from Montra's public API, and only from before the check where it matters, so it reads
// the coin the way it looked at two minutes.
import * as montra from './montra';
import { RULE, type Trade } from './rule';

export interface Who {
  buyers: number; // distinct buyers by two minutes
  read: number; // buyers whose history was read (the biggest ones)
  winners: number; // bought an earlier coin in its first hour, and that coin had graduated before this launch
  fresh: number; // no Montra trade before this launch
  seasoned: number; // traded 10 to 49 different coins before this launch
  bots: number; // traded 50 or more different coins before this launch, in the history read: likely launch bots
  creatorBought: boolean;
  creatorBlock: number; // other wallets that bought in the same block as the creator's first trade
  launchBlock: number; // wallets that bought in the very first block of trading
  flipped: number; // bought and already sold more than half within the two minutes
  top3: number; // share of the first two minutes' buy HYPE from the three biggest buyers, 0 to 1
}

const MAX_READ = 40; // wallets whose history is read, biggest first
const PAGES = 3; // up to 300 trades of each wallet's history

let gradMemo: Promise<Map<string, montra.Graduated>> | null = null;
function gradMap() {
  if (!gradMemo) gradMemo = montra.graduated().then((g) => new Map(g.map((x) => [x.address, x])));
  gradMemo.catch(() => (gradMemo = null));
  return gradMemo;
}

/** A wallet's trades back to `since`, newest first, at most PAGES pages. `complete` is false when history goes further back than was read. */
async function history(w: string, since: number) {
  const out: montra.WalletTrade[] = [];
  let before: string | undefined;
  for (let i = 0; i < PAGES; i++) {
    const d = await montra.walletTrades(w, before);
    out.push(...d.trades);
    const oldest = d.trades[d.trades.length - 1];
    if (!d.next || !oldest || oldest.t < since) return { trades: out, complete: true };
    before = d.next;
  }
  return { trades: out, complete: false };
}

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<(R | undefined)[]> {
  const out: (R | undefined)[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        try {
          out[k] = await f(items[k]);
        } catch {
          out[k] = undefined;
        }
      }
    }),
  );
  return out;
}

export async function whoBought(launchedAt: number, creator: string | undefined, all: Trade[], onProgress?: (n: number, of: number) => void): Promise<Who> {
  const T = launchedAt + RULE.checkMs;
  const seen = all.filter((x) => x.t <= T);
  const lc = (a: string) => a.toLowerCase();
  const me = creator ? lc(creator) : '';
  const paid = new Map<string, number>();
  const bought = new Map<string, number>();
  const sold = new Map<string, number>();
  for (const x of seen) {
    const w = lc(x.trader);
    if (x.isBuy) {
      paid.set(w, (paid.get(w) ?? 0) + (x.hype ?? 0));
      bought.set(w, (bought.get(w) ?? 0) + 1);
    } else sold.set(w, (sold.get(w) ?? 0) + 1);
  }
  const buyers = [...paid.keys()];
  const firstBlock = seen.find((x) => x.block !== undefined)?.block;
  const isMe = (x: Trade) => !!me && (lc(x.trader) === me || lc(x.sender ?? '') === me);
  const creatorFirst = seen.find(isMe);
  const launchBlock = new Set(seen.filter((x) => x.isBuy && x.block === firstBlock && !isMe(x)).map((x) => lc(x.trader))).size;
  const creatorBlock = creatorFirst?.block !== undefined ? new Set(seen.filter((x) => x.isBuy && x.block === creatorFirst.block && !isMe(x)).map((x) => lc(x.trader))).size : 0;
  // a wallet that sold within the window, by trade count, as a rough read of flipping
  const flipped = buyers.filter((w) => (sold.get(w) ?? 0) > 0 && (sold.get(w) ?? 0) >= (bought.get(w) ?? 0) / 2).length;
  const total = [...paid.values()].reduce((a, b) => a + b, 0);
  const top = [...paid.values()].sort((a, b) => b - a);
  const top3 = total > 0 ? (top[0] + (top[1] ?? 0) + (top[2] ?? 0)) / total : 0;

  const grads = await gradMap();
  const big = buyers.filter((w) => w !== me).sort((a, b) => (paid.get(b) ?? 0) - (paid.get(a) ?? 0)).slice(0, MAX_READ);
  let done = 0;
  onProgress?.(0, big.length);
  const reads = await pool(big, 6, async (w) => {
    const h = await history(w, launchedAt);
    onProgress?.(++done, big.length);
    const before = h.trades.filter((x) => x.t < launchedAt);
    const coins = new Set(before.map((x) => lc(x.token)));
    // A known winner, as in the research model: bought at least two coins in their first hour that had graduated
    // before this launch, and kept at least half of each for a day. Wallets that buy almost every launch are
    // left out of it, because buying everything also catches the winners.
    const early = new Map<string, { at: number; bought: bigint; sold: bigint }>();
    for (const x of [...before].reverse()) {
      const g = grads.get(lc(x.token));
      if (!g || g.graduatedAt >= launchedAt) continue;
      const e = early.get(lc(x.token));
      if (x.isBuy && x.t <= g.launchedAt + 3600_000) {
        if (e) e.bought += BigInt(x.tokenAmount || '0');
        else early.set(lc(x.token), { at: x.t, bought: BigInt(x.tokenAmount || '0'), sold: 0n });
      } else if (!x.isBuy && e && x.t <= e.at + 86_400_000) e.sold += BigInt(x.tokenAmount || '0');
    }
    const kept = [...early.values()].filter((e) => e.bought > 0n && e.sold * 2n <= e.bought).length;
    const launchBot = coins.size >= 50;
    const winner = kept >= 2 && !launchBot;
    // fresh only when the whole history was read back past the launch and nothing came before it
    return { winner, bot: launchBot, fresh: h.complete && before.length === 0, seasoned: coins.size >= 10 && !launchBot };
  });
  const ok = reads.filter(Boolean) as { winner: boolean; bot: boolean; fresh: boolean; seasoned: boolean }[];
  return {
    buyers: buyers.length,
    read: ok.length,
    winners: ok.filter((r) => r.winner).length,
    fresh: ok.filter((r) => r.fresh).length,
    seasoned: ok.filter((r) => r.seasoned).length,
    bots: ok.filter((r) => r.bot).length,
    creatorBought: !!creatorFirst && creatorFirst.isBuy,
    creatorBlock,
    launchBlock,
    flipped,
    top3,
  };
}
