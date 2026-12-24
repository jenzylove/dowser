import { describe, expect, it } from "vitest";
import { candidates, decide, ROTATE } from "../src/rotate.ts";
import { hypeForTokens, planRest, planSell, poolId, RESERVES, tokensForHype, WHYPE, type Coin } from "../src/plan.ts";

const E18 = 10n ** 18n;
const [BED, ELON, MEGA, COMP] = RESERVES;
const api = (a: string, premiumBps: number | null, depth = 10, extra: object = {}) => ({
  address: a.toLowerCase(),
  byMontra: true,
  barred: false,
  value: { trusted: true, stale: [] },
  pool: { premiumBps, depthHype: (BigInt(Math.round(depth * 1000)) * 10n ** 15n).toString() },
  ...extra,
});

describe("rotation candidates", () => {
  it("the four pools are the ones Montra lists", () => {
    // ids read from Montra's /api/composites on 24 Dec 2026
    expect(RESERVES.map((r) => poolId(r.key))).toEqual([
      "0xf22b74b49eb93770bcbdfa53d80b633f26e241d745d0f1b639f803b2f1c800a6",
      "0x3be9df9d2571896b9c9860c9dae0f5b1c60036a2f9e91500dbdbbe4c7bf1384b",
      "0xceee9335d2b6becabe0367a911d2847dc035e8522dd99585e90c87174569f6ef",
      "0xb23e12258f949cb4a64c9ac7b85fbd6b51eedc5e7df0c39a06e0aa2e0ea6eb36",
    ]);
  });
  it("drops a shallow pool, a pool far above its basket, an untrusted basket and a missing one", () => {
    const c = candidates([api(BED.asset, 50), api(ELON.asset, 20, 2), api(MEGA.asset, 200), api(COMP.asset, 10, 10, { value: { trusted: false } })]);
    expect(c.map((x) => x.healthy)).toEqual([true, false, false, false]);
    expect(c[1].why).toMatch(/depth 2.0 HYPE/);
    expect(c[2].why).toMatch(/over the 1.5% limit/);
    expect(candidates([])[0].why).toBe("Montra lists no pool");
  });
});

describe("rotation decision", () => {
  const four = (b: number, e: number, m: number, c: number) => candidates([api(BED.asset, b), api(ELON.asset, e), api(MEGA.asset, m), api(COMP.asset, c)]);
  it("stays when the cheapest is less than one point cheaper", () => {
    const d = decide(BED.asset, four(54, 62, 46, 37));
    expect(d.move).toBe(false);
    expect(d.why).toMatch(/Stay in Bedrock: Compute is only 0.17 points cheaper/);
  });
  it("moves to the cheapest when it is a point or more cheaper, and says why", () => {
    const d = decide(BED.asset, four(120, 62, 46, -30));
    expect(d).toMatchObject({ move: true, from: BED.asset.toLowerCase(), to: COMP.asset.toLowerCase(), fromBps: 120, toBps: -30 });
    expect(d.why).toBe("Moved from Bedrock to Compute: Bedrock's pool 1.20% above its basket, Compute's pool 0.30% below its basket. 1.50 points cheaper.");
  });
  it("stays when the held one is already the cheapest", () => {
    expect(decide(COMP.asset, four(120, 62, 46, -30)).move).toBe(false);
  });
  it("leaves a held composite that stopped being healthy, whatever the gap", () => {
    const c = candidates([api(BED.asset, 50, 1), api(ELON.asset, 60), api(MEGA.asset, 70), api(COMP.asset, 80)]);
    const d = decide(BED.asset, c);
    expect(d).toMatchObject({ move: true, to: ELON.asset.toLowerCase() });
    expect(d.why).toMatch(/no longer healthy/);
  });
  it("with nothing healthy, stays put", () => {
    expect(decide(BED.asset, candidates([])).move).toBe(false);
  });
  it("looks once a day and needs a one point gap, as tested", () => {
    expect(ROTATE.everyMs).toBe(24 * 3600_000);
    expect(ROTATE.bandBps).toBe(100);
  });
});

describe("rotation steps", () => {
  const sqrt = (x: bigint) => {
    let r = x, y = (x + 1n) / 2n;
    while (y < r) [r, y] = [y, (x / y + y) / 2n];
    return r;
  };
  const at = (R: (typeof RESERVES)[number], perHype: bigint): Coin => ({ key: R.key, sqrtPriceX96: sqrt(perHype << 192n) });
  it("leaving sells the whole reserve into cash at no less than 98% of spot", () => {
    const b = at(BED, 7n);
    const held = tokensForHype(b, 4n * E18);
    const coins = new Map([[BED.asset.toLowerCase(), b]]);
    const s = planSell({ round: 5, holdings: [{ asset: WHYPE, amount: 6n * E18 }, { asset: BED.asset, amount: held }], token: BED.asset, coins, floorBps: 9800, expectBps: 9950 });
    expect(s.swaps[0]).toMatchObject({ tokenIn: BED.asset, path: [BED.key] });
    expect(s.leastOut).toBe((hypeForTokens(b, held) * 9800n) / 10_000n);
    expect(s.seed.assets).toEqual([WHYPE]);
  });
  it("resting into another composite buys it in its own pool", () => {
    const c = at(COMP, 2n);
    const s = planRest({ round: 6, holdings: [{ asset: WHYPE, amount: 10n * E18 }], coins: new Map([[COMP.asset.toLowerCase(), c]]), reserve: COMP });
    expect(s.swaps[1]).toMatchObject({ tokenOut: COMP.asset, path: [COMP.key], exactOut: true });
    expect(s.spend).toBe(4n * E18);
  });
  it("refuses to rest in a second composite while another is still held", () => {
    const coins = new Map([[COMP.asset.toLowerCase(), at(COMP, 2n)], [BED.asset.toLowerCase(), at(BED, 7n)]]);
    expect(() => planRest({ round: 6, holdings: [{ asset: WHYPE, amount: 6n * E18 }, { asset: BED.asset, amount: 28n * E18 }], coins, reserve: COMP })).toThrow("another reserve is held");
  });
});
