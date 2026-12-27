import { describe, expect, it } from "vitest";
import { buyersOf, firstLook, LOOK, pendingTxs, recipientsOfTransfers, withRealBuyers } from "../src/look.ts";
import { checkEntry, RULE, type Trade } from "../src/rule.ts";

const L = 1_800_000_000_000;
const PM = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const HOOK = "0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec";
const w = (i: number) => "0x" + i.toString(16).padStart(40, "0");
const buy = (i: number, ms: number, price = 1, extra: Partial<Trade> = {}): Trade => ({ t: L + ms, isBuy: true, trader: w(i), price, id: i, ...extra });

describe("the first look", () => {
  it("records a coin with 12 buyers at 40 s", () => {
    expect(firstLook(12, LOOK.at)).toBe("record");
  });
  it("looks again later when a coin is slow at 40 s", () => {
    expect(firstLook(8, LOOK.at)).toBe("wait");
  });
  it("drops a coin still under 12 at the last look", () => {
    expect(firstLook(8, LOOK.last)).toBe("drop");
  });
  it("leaves the 60 s price window full by the two minute check", () => {
    expect(RULE.checkMs - LOOK.last).toBeGreaterThanOrEqual(60_000);
  });

  it("a coin slow at 40 s that passes at two minutes is recorded and passes", () => {
    const trades: Trade[] = [];
    let i = 1;
    for (; i <= 8; i++) trades.push(buy(i, i * 4_000, 1)); // 8 buyers by 32 s
    for (; i <= 14; i++) trades.push(buy(i, 41_000 + (i - 9) * 2_000, 1.05)); // 14 by 52 s
    for (; i <= 60; i++) trades.push(buy(i, 56_000 + (i - 15) * 1_200, 1.2)); // 60 by about 111 s
    const by = (ms: number) => trades.filter((x) => x.t <= L + ms);
    expect(firstLook(buyersOf(by(LOOK.at)), LOOK.at)).toBe("wait");
    expect(firstLook(buyersOf(by(LOOK.last)), LOOK.last)).toBe("record");
    const r = checkEntry(L, trades);
    expect(r.buyers).toBe(60);
    expect(r.pass).toBe(true);
  });
});

describe("buyers behind a router", () => {
  // 61 buyers in the first 40 s through 8 routers, as MERCURY on 25 Dec 2026: the feed shows the router as trader
  const routers = Array.from({ length: 8 }, (_, i) => w(9000 + i));
  const fresh: Trade[] = Array.from({ length: 61 }, (_, i) => {
    const r = routers[i % 8];
    return buy(i + 1, 500 + i * 60, 1, { trader: r, sender: r, tx: "0xt" + i });
  });
  const recipients = new Map(fresh.map((x, i) => [x.tx!.toLowerCase(), [w(i + 1)]]));

  it("the feed alone counts 8", () => {
    expect(buyersOf(fresh)).toBe(8);
    expect(firstLook(buyersOf(fresh), LOOK.at)).toBe("wait");
  });
  it("read from the chain it counts 61 and records at the first look", () => {
    const real = withRealBuyers(fresh, recipients);
    expect(buyersOf(real)).toBe(61);
    expect(firstLook(buyersOf(real), LOOK.at)).toBe("record");
  });
  it("asks the chain once per transaction, only for trades still on the router", () => {
    const settled = buy(500, 100, 1, { trader: w(500), sender: routers[0], tx: "0xdone" });
    expect(pendingTxs([...fresh, settled, fresh[0]])).toHaveLength(61);
  });
  it("a transaction the chain did not answer for keeps its router", () => {
    const partial = new Map([...recipients].slice(0, 30));
    expect(buyersOf(withRealBuyers(fresh, partial))).toBe(30 + 8);
  });
  it("a bundle that buys for 13 wallets in one transaction counts 13", () => {
    const t = buy(1, 1000, 1, { trader: routers[0], sender: routers[0], tx: "0xbundle" });
    const real = withRealBuyers([t], new Map([["0xbundle", Array.from({ length: 13 }, (_, i) => w(100 + i))]]));
    expect(buyersOf(real)).toBe(13);
  });
  it("sales are never credited to anyone new", () => {
    const sale: Trade = { t: L + 900, isBuy: false, trader: routers[0], sender: routers[0], tx: "0xsale", price: 1 };
    expect(withRealBuyers([sale], new Map([["0xsale", [w(77)]]]))[0].trader).toBe(routers[0]);
  });
});

describe("who received the coin in a transaction", () => {
  const router = w(9000);
  it("a buy through a router: the wallet, not the router", () => {
    expect(recipientsOfTransfers([{ from: PM, to: router }, { from: router, to: w(1) }], [PM, HOOK])).toEqual([w(1)]);
  });
  it("a bundle: every wallet", () => {
    const t = [{ from: PM, to: router }, ...Array.from({ length: 13 }, (_, i) => ({ from: router, to: w(10 + i) }))];
    expect(recipientsOfTransfers(t, [PM, HOOK])).toHaveLength(13);
  });
  it("a sale: nobody", () => {
    expect(recipientsOfTransfers([{ from: w(1), to: router }, { from: router, to: PM }], [PM, HOOK])).toEqual([]);
  });
  it("leaves out the launch hook and the zero address", () => {
    const t = [{ from: PM, to: router }, { from: router, to: w(1) }, { from: router, to: HOOK }, { from: w(1), to: "0x0000000000000000000000000000000000000000" }];
    expect(recipientsOfTransfers(t, [PM, HOOK])).toEqual([]);
  });
});
