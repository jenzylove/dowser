import { describe, expect, it } from "vitest";
import { getAddress, type Address } from "viem";
import { checkEntry, checkExit, RULE, type Trade } from "../src/rule.ts";
import {
  K,
  launchKey,
  planBuy,
  planSell,
  poolId,
  priceOf,
  tokensForHype,
  WHYPE,
  type Coin,
} from "../src/plan.ts";

const L = 1_000_000;
const buys = (n: number, t: number, price: number): Trade[] =>
  Array.from({ length: n }, (_, i) => ({ t: t + i, isBuy: true, trader: `0x${(i + 1).toString(16).padStart(40, "0")}`, price }));

describe("entry rule", () => {
  it("passes 50 buyers with a flat price", () => {
    const r = checkEntry(L, buys(50, L + 1000, 1e-8));
    expect(r.pass).toBe(true);
    expect(r.buyers).toBe(50);
  });
  it("counts a wallet once and ignores trades after the check", () => {
    const t = buys(49, L + 1000, 1e-8);
    t.push({ ...t[0], t: L + 2000 });
    t.push({ t: L + RULE.checkMs + 1, isBuy: true, trader: "0xnew", price: 1e-8 });
    expect(checkEntry(L, t).pass).toBe(false);
    expect(checkEntry(L, t).buyers).toBe(49);
  });
  it("refuses a coin already more than 1.5x its first trade", () => {
    const t = buys(60, L + 1000, 1e-8);
    t.push({ t: L + 100_000, isBuy: true, trader: "0xlate", price: 1.6e-8 });
    expect(checkEntry(L, t).pass).toBe(false);
  });
  it("sells are not buyers", () => {
    const t = buys(50, L + 1000, 1e-8).map((x, i) => (i < 5 ? { ...x, isBuy: false } : x));
    expect(checkEntry(L, t).buyers).toBe(45);
  });
});

describe("exit rule", () => {
  const pos = () => ({ token: "0x", entryAt: 0, entryPrice: 1, peak: 1 });
  it("takes 5x", () => expect(checkExit(pos(), 5, 1)).toBe("target"));
  it("cuts at half", () => expect(checkExit(pos(), 0.5, 1)).toBe("floor"));
  it("trails 30% off the peak", () => {
    const p = pos();
    expect(checkExit(p, 3, 1)).toBeNull();
    expect(checkExit(p, 2.2, 2)).toBeNull();
    expect(checkExit(p, 2.0, 3)).toBe("trail");
  });
  it("leaves after 6 hours", () => expect(checkExit(pos(), 1.1, RULE.holdMs)).toBe("time"));
});

const COIN = getAddress("0x00000000000000000000000000000000000000c0") as Address;
const OTHER = getAddress("0xfffffffffffffffffffffffffffffffffffff0c1") as Address;
// 1e6 tokens per HYPE: sqrtP = sqrt(1e6) * 2^96
const coin = (t: Address, tokensPerHype = 1_000_000n): Coin => ({ key: launchKey(t), sqrtPriceX96: sqrt(tokensPerHype) << 96n });
function sqrt(n: bigint) {
  let x = n, y = (x + 1n) / 2n;
  while (y < x) [x, y] = [y, (y + n / y) / 2n];
  return x;
}
const E18 = 10n ** 18n;

describe("plan", () => {
  it("pool id of a launch key is the v4 hash", () => {
    expect(poolId(launchKey(COIN))).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("spot math", () => {
    expect(tokensForHype(coin(COIN), E18)).toBe(1_000_000n * E18);
    expect(priceOf(coin(COIN))).toBeCloseTo(1e-6);
  });

  it("buy: one slot of cash, exact out under spot, seed at 1/K in the same ratio", () => {
    const coins = new Map([[COIN.toLowerCase(), coin(COIN)]]);
    const s = planBuy({ round: 2, holdings: [{ asset: WHYPE, amount: 10n * E18 }], token: COIN, coins, openPositions: 0 });
    expect(s.spend).toBe((10n * E18 * 98n) / 100n / 5n);
    expect(s.tokensOut).toBe((tokensForHype(coin(COIN), s.spend) * 9600n) / 10_000n);
    expect(s.swaps[0]).toMatchObject({ tokenIn: WHYPE, amount: s.spend });
    expect(s.swaps[1]).toMatchObject({ tokenOut: COIN, exactOut: true, amount: s.tokensOut, limit: s.spend });
    expect(s.seed.assets).toEqual([COIN, WHYPE]); // sorted
    expect(s.seed.units).toEqual([s.tokensOut / K, (10n * E18 - s.spend) / K]);
    expect(s.seed.paths[0]).toHaveLength(1);
    expect(s.seed.paths[1]).toHaveLength(0);
    expect(s.seed.symbol).toBe("DWSR2");
    expect(s.seed.name).toBe("Dowser Round 2");
  });

  it("buy: refuses a sixth position and a coin already held", () => {
    const coins = new Map([[COIN.toLowerCase(), coin(COIN)]]);
    const h = [{ asset: WHYPE, amount: E18 }];
    expect(() => planBuy({ round: 2, holdings: h, token: COIN, coins, openPositions: 5 })).toThrow();
    expect(() =>
      planBuy({ round: 2, holdings: [...h, { asset: COIN, amount: E18 }], token: COIN, coins, openPositions: 1 }),
    ).toThrow();
  });

  it("sell: whole coin into cash under a floor, kept coin untouched, cash need under spot", () => {
    const coins = new Map([
      [COIN.toLowerCase(), coin(COIN)],
      [OTHER.toLowerCase(), coin(OTHER)],
    ]);
    const holdings = [
      { asset: WHYPE, amount: 8n * E18 },
      { asset: COIN, amount: 2_000_000n * E18 }, // 2 HYPE at spot
      { asset: OTHER, amount: 1_000_000n * E18 },
    ];
    const s = planSell({ round: 3, holdings, token: COIN, coins });
    expect(s.spotOut).toBe(2n * E18);
    expect(s.leastOut).toBe((2n * E18 * 85n) / 100n);
    expect(s.seed.assets).toEqual([WHYPE, OTHER].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)));
    const wi = s.seed.assets.indexOf(WHYPE);
    expect(s.seed.units[wi]).toBe((8n * E18 + (2n * E18 * 97n) / 100n) / K);
    expect(s.swaps[0]).toMatchObject({ tokenIn: COIN, exactOut: false, limit: s.leastOut });
    expect(s.swaps[1]).toMatchObject({ tokenOut: WHYPE });
    expect(s.minNewShares).toBeLessThan(K * E18);
  });

  it("sell: the last coin leaves a cash only round", () => {
    const coins = new Map([[COIN.toLowerCase(), coin(COIN)]]);
    const s = planSell({
      round: 4,
      holdings: [
        { asset: WHYPE, amount: E18 },
        { asset: COIN, amount: 1_000_000n * E18 },
      ],
      token: COIN,
      coins,
    });
    expect(s.seed.assets).toEqual([WHYPE]);
  });
});
