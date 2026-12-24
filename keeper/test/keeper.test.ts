import { describe, expect, it } from "vitest";
import { getAddress, type Address } from "viem";
import { checkEntry, checkExit, RULE, type Trade } from "../src/rule.ts";
import {
  K,
  hypeForTokens,
  keyFor,
  launchKey,
  planBuy,
  planRest,
  planRestMint,
  poolCostPerShare,
  partRoute,
  KNTQ,
  MONTRA,
  planSell,
  RESERVE,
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
  it("measures the price from the very first trade when the launch second holds several", () => {
    // Real case, Dec 23 2026: four buys landed in the launch second and lifted the price 2.8 times.
    // Montra's API returns trades newest first, so they arrive here in reverse.
    const launch: Trade[] = [6.06e-8, 9.37e-8, 1.547e-7, 1.679e-7].map((price, i) => ({ t: L, isBuy: true, trader: `0xa${i}`, price, id: 100 + i }));
    const crowd = buys(60, L + 5000, 2.44e-7).map((x, i) => ({ ...x, id: 200 + i }));
    const r = checkEntry(L, [...launch, ...crowd].reverse());
    expect(r.firstPrice).toBe(6.06e-8);
    expect(r.lastPrice / r.firstPrice).toBeGreaterThan(4);
    expect(r.pass).toBe(false);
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
    expect(s.seed.name).toBe("Dowser");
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

  // Bedrock at 7 shares per HYPE, in its own 0.3% pool
  const bedrock = (perHype = 7n): Coin => ({ key: RESERVE.key, sqrtPriceX96: sqrt(perHype << 192n) });

  it("the reserve trades in its own pool, coins in their launch pool", () => {
    expect(keyFor(RESERVE.asset)).toEqual(RESERVE.key);
    expect(keyFor(RESERVE.asset).fee).toBe(3000);
    expect(keyFor(COIN)).toEqual(launchKey(COIN));
  });

  it("rest: 40% of resting cash into the reserve, exact out under spot", () => {
    const b = bedrock();
    const coins = new Map([[RESERVE.asset.toLowerCase(), b]]);
    const s = planRest({ round: 4, holdings: [{ asset: WHYPE, amount: 10n * E18 }], coins });
    expect(s.spend).toBe(4n * E18);
    expect(s.tokensOut).toBe((tokensForHype(b, 4n * E18) * 9850n) / 10_000n);
    expect(s.seed.symbol).toBe("DWSR4");
    expect(s.seed.assets.map((a) => a.toLowerCase()).sort()).toEqual([RESERVE.asset.toLowerCase(), WHYPE.toLowerCase()].sort());
    const i = s.seed.assets.indexOf(WHYPE);
    expect(s.seed.units[i]).toBe((6n * E18) / K);
    expect(s.seed.units[1 - i]).toBe(s.tokensOut / K);
    expect(s.seed.paths[1 - i]).toEqual([RESERVE.key]);
    expect(s.swaps[0]).toMatchObject({ tokenIn: WHYPE, amount: 4n * E18, exactOut: false });
    expect(s.swaps[1]).toMatchObject({ tokenOut: RESERVE.asset, path: [RESERVE.key], exactOut: true, amount: s.tokensOut, limit: 4n * E18 });
  });

  it("rest: tops up only the gap, and refuses when the reserve is at its share", () => {
    const b = bedrock();
    const coins = new Map([[RESERVE.asset.toLowerCase(), b]]);
    const held = tokensForHype(b, 2n * E18); // worth 2 HYPE beside 8 HYPE of cash
    const s = planRest({ round: 5, holdings: [{ asset: WHYPE, amount: 8n * E18 }, { asset: RESERVE.asset, amount: held }], coins });
    const worth = hypeForTokens(b, held);
    expect(s.spend).toBe(((8n * E18 + worth) * 4000n) / 10_000n - worth);
    const r = s.seed.assets.findIndex((a) => a === RESERVE.asset);
    expect(s.seed.units[r]).toBe((held + s.tokensOut) / K);
    const full = tokensForHype(b, 4n * E18);
    expect(() => planRest({ round: 6, holdings: [{ asset: WHYPE, amount: 6n * E18 }, { asset: RESERVE.asset, amount: full }], coins })).toThrow("at its share");
  });

  it("rest by making: the vault unwraps the gap and the zap mints exact new shares into it", () => {
    const b = bedrock();
    const coins = new Map([[RESERVE.asset.toLowerCase(), b]]);
    const VAULT = "0x00000000000000000000000000000000000000aa" as const;
    const parts = [MONTRA, WHYPE, KNTQ];
    // one share costs 0.16 HYPE to make: 0.03 of MONTRA, 0.09 of cash, 0.04 of KNTQ
    const partCost = [3n * 10n ** 16n, 9n * 10n ** 16n, 4n * 10n ** 16n];
    const s = planRestMint({ round: 5, holdings: [{ asset: WHYPE, amount: 10n * E18 }], coins, vault: VAULT, parts, partCost, deadline: 99n });
    expect(s.spend).toBe(4n * E18);
    // sized 1% under what the gap makes at the quote
    expect(s.tokensOut).toBe((((4n * E18 * 9900n) / 10_000n) * E18) / (16n * 10n ** 16n));
    // the only trade is the unwrap: nothing is bought in the reserve's pool
    expect(s.swaps).toHaveLength(1);
    expect(s.swaps[0]).toMatchObject({ tokenIn: WHYPE, path: [], amount: 4n * E18 });
    expect(s.nest.value).toBe(4n * E18);
    expect(s.nest.pool).toEqual(RESERVE.key);
    expect(s.nest.buy).toMatchObject({ composite: RESERVE.asset, shares: s.tokensOut, to: VAULT, deadline: 99n });
    expect(s.nest.buy.routes).toEqual(parts.map((p) => partRoute(p)));
    expect(s.nest.buy.routes[1]).toEqual([]);
    expect(s.nest.buy.routes[0]).toHaveLength(2);
    // each part may cost 3% over the quote, and no more
    s.nest.buy.maxSpend.forEach((m, i) => expect(m).toBe((partCost[i] * s.tokensOut * 103n) / 100n / E18 + 1n));
    // the round holds the cash left and the shares made
    const i = s.seed.assets.indexOf(WHYPE);
    expect(s.seed.units[i]).toBe((6n * E18) / K);
    expect(s.seed.units[1 - i]).toBe(s.tokensOut / K);
  });

  it("rest by making: tops up Bedrock already held, and refuses a part it has no route for", () => {
    const b = bedrock();
    const coins = new Map([[RESERVE.asset.toLowerCase(), b]]);
    const VAULT = "0x00000000000000000000000000000000000000aa" as const;
    const held = tokensForHype(b, 2n * E18);
    const partCost = [3n * 10n ** 16n, 9n * 10n ** 16n, 4n * 10n ** 16n];
    const s = planRestMint({ round: 6, holdings: [{ asset: WHYPE, amount: 8n * E18 }, { asset: RESERVE.asset, amount: held }], coins, vault: VAULT, parts: [MONTRA, WHYPE, KNTQ], partCost, deadline: 1n });
    const r = s.seed.assets.findIndex((a) => a === RESERVE.asset);
    expect(s.seed.units[r]).toBe((held + s.tokensOut) / K);
    expect(() => planRestMint({ round: 6, holdings: [{ asset: WHYPE, amount: 8n * E18 }], coins, vault: VAULT, parts: [COIN, WHYPE], partCost: [1n, 1n], deadline: 1n })).toThrow("no route");
    expect(() => planRestMint({ round: 6, holdings: [{ asset: WHYPE, amount: 6n * E18 }, { asset: RESERVE.asset, amount: tokensForHype(b, 4n * E18) }], coins, vault: VAULT, parts: [MONTRA, WHYPE, KNTQ], partCost, deadline: 1n })).toThrow("at its share");
  });

  it("the pool's price for a share is spot plus its 0.3% fee", () => {
    const b = bedrock();
    expect(poolCostPerShare(b)).toBe((hypeForTokens(b, E18) * 1_003_000n) / 1_000_000n);
  });

  it("a launch buy carries the reserve whole and spends cash only", () => {
    const b = bedrock();
    const held = tokensForHype(b, 4n * E18);
    const coins = new Map([
      [RESERVE.asset.toLowerCase(), b],
      [COIN.toLowerCase(), coin(COIN)],
    ]);
    const s = planBuy({ round: 5, holdings: [{ asset: WHYPE, amount: 6n * E18 }, { asset: RESERVE.asset, amount: held }], token: COIN, coins, openPositions: 0 });
    expect(s.spend).toBe((6n * E18 * 98n) / 100n / 5n);
    const r = s.seed.assets.findIndex((a) => a === RESERVE.asset);
    expect(s.seed.units[r]).toBe(held / K);
    expect(s.seed.paths[r]).toEqual([RESERVE.key]);
    expect(s.swaps.every((x) => x.tokenIn !== RESERVE.asset && x.tokenOut !== RESERVE.asset)).toBe(true);
  });
});
