import { describe, expect, it } from "vitest";
import { hypeForTokens, K, planSpread, RESERVES, restingMoney, spreadDue, tokensForHype, WHYPE, type Coin, type Holding } from "../src/plan.ts";

const E18 = 10n ** 18n;
const lc = (a: string) => a.toLowerCase();
// four pools at different prices: 4, 9, 16 and 25 basket shares per HYPE
const coins = new Map<string, Coin>(RESERVES.map((r, i) => [lc(r.asset), { key: r.key, sqrtPriceX96: BigInt(i + 2) << 96n }]));
const worth = (i: number, hype: bigint): Holding => ({ asset: RESERVES[i].asset, amount: tokensForHype(coins.get(lc(RESERVES[i].asset))!, hype) });
const cash = (hype: bigint): Holding => ({ asset: WHYPE, amount: hype });
const tenth = E18 / 10n;

describe("resting in all four baskets", () => {
  it("from cash alone: buys all four in equal parts, 10% of resting money each", () => {
    const s = planSpread({ round: 5, holdings: [cash(10n * E18)], coins });
    expect(s.sells).toHaveLength(0);
    expect(s.buys.map((b) => b.symbol)).toEqual(RESERVES.map((r) => r.symbol));
    s.buys.forEach((b, i) => {
      expect(b.spend).toBe(E18);
      expect(b.tokensOut).toBe((tokensForHype(coins.get(lc(RESERVES[i].asset))!, E18) * 9850n) / 10_000n);
    });
    // unwrap exactly what the buys may cost, then four exact buys
    expect(s.swaps[0]).toMatchObject({ tokenIn: WHYPE, path: [], amount: 4n * E18 });
    expect(s.swaps.slice(1).every((x) => x.exactOut && x.limit === E18)).toBe(true);
    expect(s.seed.assets).toHaveLength(5);
    expect(s.seed.units[s.seed.assets.indexOf(WHYPE)]).toBe((6n * E18) / K);
    expect(s.minNewShares).toBe((K * E18 * 999n) / 1000n);
  });

  it("from Bedrock alone: sells three quarters of it and buys the other three, in one step", () => {
    const h = [cash(6n * E18), worth(0, 4n * E18)];
    const s = planSpread({ round: 5, holdings: h, coins });
    expect(s.sells).toHaveLength(1);
    expect(s.sells[0].symbol).toBe("BEDROCK");
    expect(s.sells[0].tokens).toBe((h[1].amount * 3n) / 4n);
    expect(s.sells[0].leastOut).toBe((3n * E18 * 9800n) / 10_000n);
    expect(s.buys.map((b) => b.symbol)).toEqual(["ELON", "MEGACAP", "COMPUTE"]);
    // the sale's least proceeds fall 0.06 short of the three buys: only that much cash is unwrapped
    const unwrap = s.swaps.find((x) => x.tokenIn === WHYPE)!;
    expect(unwrap.amount).toBe(3n * E18 - (3n * E18 * 9800n) / 10_000n);
    expect(s.swaps[0].tokenIn).toBe(RESERVES[0].asset); // the sale comes first
    // cash is never both unwrapped and wrapped in one step: the vault refuses a round trip
    expect(s.swaps.some((x) => x.tokenOut === WHYPE)).toBe(false);
    const i = s.seed.assets.indexOf(RESERVES[0].asset);
    expect(s.seed.units[i]).toBe((h[1].amount - s.sells[0].tokens) / K);
    expect(s.seed.assets).toHaveLength(5);
  });

  it("when the sales cover the buys, what is left is wrapped back into cash", () => {
    const h = [cash(6n * E18), worth(0, 20n * tenth), worth(1, 9n * tenth), worth(2, 9n * tenth), worth(3, 9n * tenth)];
    const s = planSpread({ round: 6, holdings: h, coins, idle: tenth });
    expect(s.sells).toHaveLength(1);
    expect(s.buys).toHaveLength(3);
    expect(s.swaps.some((x) => x.tokenIn === WHYPE)).toBe(false);
    expect(s.swaps[s.swaps.length - 1]).toMatchObject({ tokenOut: WHYPE, path: [] });
    const m = restingMoney(h, coins);
    const each = (m.total * 4000n) / 10_000n / 4n;
    const over = hypeForTokens(coins.get(lc(RESERVES[0].asset))!, h[1].amount) - each;
    const spend = s.buys.reduce((a, b) => a + b.spend, 0n);
    const need = 6n * E18 + tenth + (over * 9950n) / 10_000n - spend;
    expect(s.seed.units[s.seed.assets.indexOf(WHYPE)]).toBe(need / K);
    // a sale at its floor still mints: the least shares fall in step with the cash
    expect(s.minNewShares).toBeLessThan((K * E18 * 999n) / 1000n);
    expect(s.minNewShares).toBeGreaterThan((K * E18 * 990n) / 1000n);
  });

  it("loose HYPE pays for the buys first: less is unwrapped, by exactly that much", () => {
    const h = [cash(6n * E18), worth(0, 4n * E18)];
    const plain = planSpread({ round: 5, holdings: h, coins });
    const s = planSpread({ round: 5, holdings: h, coins, idle: E18 / 100n });
    const u0 = plain.swaps.find((x) => x.tokenIn === WHYPE)!.amount;
    const u1 = s.swaps.find((x) => x.tokenIn === WHYPE)!.amount;
    expect(u1).toBe(u0 - E18 / 100n);
    expect(s.swaps.some((x) => x.tokenOut === WHYPE)).toBe(false);
    // the round keeps the WHYPE that was not unwrapped
    const i = s.seed.assets.indexOf(WHYPE);
    expect(s.seed.units[i]).toBe((6n * E18 - u1) / K);
  });

  it("when the sales and the loose HYPE together cover the buys, nothing is unwrapped and all of it is wrapped", () => {
    const h = [cash(6n * E18), worth(0, 4n * E18)];
    // the sale's least proceeds fall 0.06 short of the buys; a tenth of loose HYPE covers that
    const s = planSpread({ round: 5, holdings: h, coins, idle: tenth });
    expect(s.swaps.some((x) => x.tokenIn === WHYPE)).toBe(false);
    expect(s.swaps[s.swaps.length - 1]).toMatchObject({ tokenIn: "0x0000000000000000000000000000000000000000", tokenOut: WHYPE, path: [] });
    const spend = s.buys.reduce((a, b) => a + b.spend, 0n);
    const need = 6n * E18 + tenth + (3n * E18 * 9950n) / 10_000n - spend;
    expect(s.seed.units[s.seed.assets.indexOf(WHYPE)]).toBe(need / K);
    expect(s.minNewShares).toBeLessThan((K * E18 * 999n) / 1000n);
    expect(s.minNewShares).toBeGreaterThan((K * E18 * 990n) / 1000n);
  });

  it("refuses when every basket is at its share, and when cash cannot cover the buys", () => {
    const even = [cash(6n * E18), worth(0, E18), worth(1, E18), worth(2, E18), worth(3, E18)];
    expect(() => planSpread({ round: 6, holdings: even, coins })).toThrow("at their share");
    expect(() => planSpread({ round: 6, holdings: [cash(E18)], coins, targetBps: 10_000n })).toThrow("not enough cash");
  });

  it("says when there is work, in words, and stays quiet otherwise", () => {
    expect(spreadDue([cash(6n * E18), worth(0, 4n * E18)], coins)).toMatch(/Spread the resting money across 4/);
    const even = [cash(6n * E18), worth(0, E18), worth(1, E18), worth(2, E18), worth(3, E18)];
    expect(spreadDue(even, coins)).toBeNull();
    // a launch sale brought cash back: the baskets are now a quarter of resting money
    const thin = [cash(12n * E18), worth(0, E18), worth(1, E18), worth(2, E18), worth(3, E18)];
    expect(spreadDue(thin, coins)).toMatch(/Topped the baskets back up/);
    // one basket ran: 1.6 of 4.6 is 34.8% of the baskets, more than 5 points over a quarter
    const run = [cash(6n * E18), worth(0, 16n * tenth), worth(1, E18), worth(2, E18), worth(3, E18)];
    expect(spreadDue(run, coins)).toMatch(/Set the baskets back to equal parts: Bedrock had drifted to 34\.8%/);
    // 1.2 of 4.2 is 28.6%: 3.6 points over a quarter, left alone
    expect(spreadDue([cash(6n * E18), worth(0, 12n * tenth), worth(1, E18), worth(2, E18), worth(3, E18)], coins)).toBeNull();
    expect(spreadDue([], coins)).toBeNull();
  });

  it("carries a launch coin whole while the baskets are set", () => {
    const COIN = "0x00000000000000000000000000000000000000c1" as const;
    const all = new Map(coins);
    all.set(COIN, { key: { ...RESERVES[0].key, currency1: COIN }, sqrtPriceX96: 7n << 96n });
    const h = [cash(6n * E18), worth(0, 4n * E18), { asset: COIN, amount: 123n * E18 }];
    const s = planSpread({ round: 7, holdings: h, coins: all });
    expect(s.swaps.every((x) => x.tokenIn !== COIN && x.tokenOut !== COIN)).toBe(true);
    expect(s.seed.units[s.seed.assets.indexOf(COIN)]).toBe((123n * E18) / K);
  });
});
