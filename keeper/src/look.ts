// The first look at a launch, and who really bought it.
//
// Montra's trades feed shows the router as the buyer of a fresh trade, and fills in the real buyer 35 to 70
// seconds later. Until then every buyer behind one router counts as one: MERCURY (25 Dec 2026) had 61 buyers in
// its first 40 seconds and the feed showed 8. A trade whose trader still equals its sender is one of these.
// Its real buyers are the wallets the coin was sent to in that transaction, read from the chain.
import type { Trade } from "./rule.ts";

export const LOOK = {
  at: 40_000, // ms after launch: first look at the crowd
  last: 55_000, // last look: recording from here still leaves the 60 s price window full by the buy
  buyers: 12, // buyers by then to start recording the pool
};

/** At a look: start recording, look once more later, or drop the coin. */
export function firstLook(buyers: number, ageMs: number, look = LOOK): "record" | "wait" | "drop" {
  if (buyers >= look.buyers) return "record";
  return ageMs < look.last ? "wait" : "drop";
}

/** A buy the feed still credits to its router. */
export const pending = (x: Trade) => x.isBuy && !!x.sender && !!x.tx && x.trader.toLowerCase() === x.sender.toLowerCase();

/** Transactions whose buyers still need reading from the chain. */
export const pendingTxs = (trades: Trade[]) => [...new Set(trades.filter(pending).map((x) => x.tx!.toLowerCase()))];

/**
 * Each pending buy is credited to the wallets its transaction sent the coin to, one trade per wallet.
 * A transaction the chain could not answer for keeps its router, as before.
 */
export function withRealBuyers(trades: Trade[], recipients: Map<string, string[]>): Trade[] {
  const out: Trade[] = [];
  for (const x of trades) {
    const r = pending(x) ? recipients.get(x.tx!.toLowerCase()) : undefined;
    if (!r || r.length === 0) out.push(x);
    else for (const who of r) out.push({ ...x, trader: who });
  }
  return out;
}

/**
 * Who received the coin in one transaction: every address sent the coin, less any address that passed it on
 * (a router), the pool manager, the launch hook and the zero address. A sale yields nobody.
 */
export function recipientsOfTransfers(transfers: { from: string; to: string }[], exclude: string[]): string[] {
  const from = new Set(transfers.map((t) => t.from.toLowerCase()));
  const skip = new Set([...exclude.map((a) => a.toLowerCase()), "0x0000000000000000000000000000000000000000"]);
  return [...new Set(transfers.map((t) => t.to.toLowerCase()))].filter((a) => !from.has(a) && !skip.has(a));
}

/** Distinct buyers among the trades. */
export const buyersOf = (trades: Trade[]) => new Set(trades.filter((x) => x.isBuy).map((x) => x.trader.toLowerCase())).size;
