// Where early buyers got their money, and the bundle groups that follow from it.
// A bundle is several early buyers of one coin funded by the same plain wallet
// shortly before they bought. Money from contracts (routers, the pool manager,
// bridges) and from busy service wallets never links wallets.

import type { Params } from "./params.ts";
import { HOUR, type Coin } from "./types.ts";

export interface FundEdge {
  from: number; // wallet id of the sender
  t: number; // ms
  contract: boolean; // the sender has code
  nonce?: number; // transactions the sender had sent as of this transfer's block, if looked up
  hype: number; // native HYPE sent, 0 for a coin transfer
  token?: string; // set when the transfer was of a coin, its address
}

// Incoming transfers per wallet id, oldest first.
export type Funding = Map<number, FundEdge[]>;

export interface BundleGroup {
  funder: number;
  members: number[]; // early buyers, in buy order
  at: number[]; // moment each member is known as part of the group
  until: number; // the funder counts as a hub from here on, Infinity if never
}

export interface CoinFunding {
  groups: BundleGroup[];
  creatorFunded: Map<number, number>; // wallet to the moment it is known as creator funded
}

// First buy of each wallet in the coin's first minutes, creator left out.
export function earlyBuyers(c: Coin, P: Params): Map<number, number> {
  const end = c.launchedAt + P.BUNDLE_LAUNCH_MIN * 60_000;
  const out = new Map<number, number>();
  for (let i = 0; i < c.n && c.t[i] <= end; i++) {
    if (!c.buy[i] || c.w[i] === c.creator || out.has(c.w[i])) continue;
    out.set(c.w[i], c.t[i]);
  }
  return out;
}

// Edges that can link w to its funder for this coin: from a plain wallet, big enough,
// inside the window before the buy, and HYPE or this coin.
export function linkEdges(c: Coin, P: Params, funding: Funding, w: number, buyT: number): FundEdge[] {
  const list = funding.get(w);
  if (!list) return [];
  const from = buyT - P.BUNDLE_FUND_WINDOW_H * HOUR;
  const out: FundEdge[] = [];
  for (const e of list) {
    if (e.contract || e.from === w || e.t > buyT || e.t < from) continue;
    // A sender with thousands of transactions is a service (exchange, bridge solver), not a farm.
    if (e.nonce === undefined || e.nonce >= P.BUNDLE_HUB_NONCE) continue;
    if (e.token !== undefined ? e.token !== c.address : e.hype < P.BUNDLE_MIN_FUND_HYPE) continue;
    out.push(e);
  }
  return out;
}

// When each funder becomes a hub: the moment it has funded BUNDLE_HUB_WALLETS different
// early buyers across all coins. Exchanges and services fan out to everyone; people do not.
export function hubTimes(coins: Coin[], P: Params, funding: Funding): Map<number, number> {
  const firstFund = new Map<number, Map<number, number>>(); // funder to wallet to first time
  for (const c of coins) {
    for (const [w, bt] of earlyBuyers(c, P)) {
      for (const e of linkEdges(c, P, funding, w, bt)) {
        let m = firstFund.get(e.from);
        if (!m) firstFund.set(e.from, (m = new Map()));
        const prev = m.get(w);
        // Known once the funded wallet buys, so the hub count never looks ahead.
        if (prev === undefined || bt < prev) m.set(w, bt);
      }
    }
  }
  const out = new Map<number, number>();
  for (const [f, m] of firstFund) {
    if (m.size < P.BUNDLE_HUB_WALLETS) continue;
    const ts = [...m.values()].sort((x, y) => x - y);
    out.set(f, ts[P.BUNDLE_HUB_WALLETS - 1]);
  }
  return out;
}

// Bundle groups and creator funded wallets of one coin.
export function coinFunding(
  c: Coin,
  P: Params,
  funding: Funding,
  hubs: Map<number, number>,
  creatorGroup: Set<number>,
  creatorKnownAt: number,
): CoinFunding {
  const buyers = earlyBuyers(c, P);
  const byFunder = new Map<number, Map<number, number>>(); // funder to member to buy time
  const creatorFunded = new Map<number, number>();
  for (const [w, bt] of buyers) {
    for (const e of linkEdges(c, P, funding, w, bt)) {
      if (creatorGroup.has(e.from) && !creatorGroup.has(w)) {
        const at = Math.max(bt, creatorKnownAt);
        creatorFunded.set(w, Math.min(creatorFunded.get(w) ?? Infinity, at));
      }
      let m = byFunder.get(e.from);
      if (!m) byFunder.set(e.from, (m = new Map()));
      m.set(w, bt);
    }
  }
  const groups: BundleGroup[] = [];
  for (const [f, m] of byFunder) {
    // A funder that also bought early is part of its own group.
    const fb = buyers.get(f);
    if (fb !== undefined) m.set(f, fb);
    if (m.size < P.BUNDLE_MIN_GROUP) continue;
    const order = [...m.entries()].sort((x, y) => x[1] - y[1]);
    // The group exists once its MIN_GROUP-th member has bought.
    const formed = order[P.BUNDLE_MIN_GROUP - 1][1];
    groups.push({
      funder: f,
      members: order.map((x) => x[0]),
      at: order.map((x) => Math.max(x[1], formed)),
      until: hubs.get(f) ?? Infinity,
    });
  }
  return { groups, creatorFunded };
}
