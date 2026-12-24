import { describe, expect, it } from "vitest";
import { CoinState, coinFeatures, coreFacts } from "../src/features.ts";
import { withParams } from "../src/params.ts";
import { WalletIndex } from "../src/wallets.ts";
import { type FundRow, H, L, type Spec, build, fundingOf, runnerRows, truncate } from "./fixtures.ts";

const P = withParams();

function featuresAt(
  specs: Spec[],
  target: string,
  T: number,
  entry?: { t: number; price: number; creatorHeld: number },
  fund: FundRow[] = [],
) {
  const { coins, ids } = build(specs);
  const funding = fundingOf(fund, ids);
  const W = new WalletIndex(coins, P, ids.size, funding);
  W.advanceTo(T);
  const c = coins.find((x) => x.address === target)!;
  const st = new CoinState(c);
  st.advance(T);
  return { f: coinFeatures(st, T, { wallets: W, P, peers: coins, entry }), ids, st };
}

describe("holders and concentration", () => {
  const rows: Spec["rows"] = [
    [0, "dev", "b", 100, 1],
    [3600, "a", "b", 100, 1],
    [3700, "b", "b", 100, 1],
    [3800, "c", "b", 100, 1],
    [30 * 3600, "d", "b", 100, 1],
    [30 * 3600 + 10, "a", "s", 100, 1],
  ];

  it("rebuilds holders from trades and counts growth over 24 hours", () => {
    const { f } = featuresAt([{ address: "0xa", rows }], "0xa", L + 31 * H);
    expect(f.holdersAtT).toBe(4); // dev, b, c, d
    expect(f.holderGrowth24h).toBe(0); // 4 at hour 7, 4 now
    expect(f.buyers6h).toBe(1);
    expect(f.buyers24h).toBe(1);
  });

  it("top 10 share is of what wallets hold", () => {
    const many: Spec["rows"] = [[0, "whale", "b", 1000, 1]];
    for (let i = 0; i < 20; i++) many.push([100 + i, `w${i}`, "b", 10, 1]);
    const { f } = featuresAt([{ address: "0xa", rows: many }], "0xa", L + 2 * H);
    expect(f.top10Share).toBeCloseTo((1000 + 90) / 1200, 6);
  });

  it("creator group sold share", () => {
    const r: Spec["rows"] = [
      [0, "dev", "b", 100, 1, 1],
      [0, "pal", "b", 100, 1, 1],
      [100, "x", "b", 100, 1, 9],
      [200, "dev", "s", 100, 1, 10],
    ];
    const { f } = featuresAt([{ address: "0xa", creator: "dev", rows: r }], "0xa", L + H);
    expect(f.creatorSoldFrac).toBeCloseTo(0.5, 6);
  });

  it("creator sold since entry", () => {
    const r: Spec["rows"] = [
      [0, "dev", "b", 100, 1, 1],
      [100, "x", "b", 100, 1, 9],
      [7200, "dev", "s", 40, 1, 10],
    ];
    const { f } = featuresAt([{ address: "0xa", creator: "dev", rows: r }], "0xa", L + 3 * H, {
      t: L + H,
      price: 1,
      creatorHeld: 100,
    });
    expect(f.creatorSoldSinceEntry).toBeCloseTo(0.4, 6);
  });

  it("wash share is the top 3 wallets of 24 hour volume", () => {
    const r: Spec["rows"] = [
      [0, "dev", "b", 100, 1],
      [10, "a", "b", 10, 1],
      [20, "b", "b", 10, 1],
      [30, "c", "b", 10, 1],
      [40, "d", "b", 70, 1],
    ];
    const { f } = featuresAt([{ address: "0xa", rows: r }], "0xa", L + H);
    expect(f.washShare).toBeCloseTo(180 / 200, 6);
    expect(f.vol24hHype).toBeCloseTo(200, 6);
  });
});

describe("wallet classes in features", () => {
  it("counts finders who hold and finders who sold", () => {
    const specs: Spec[] = [
      { address: "0xa", rows: runnerRows(["f1", "f2", "f3"]) },
      { address: "0xb", rows: runnerRows(["f1", "f2", "f3"]) },
      {
        address: "0xc",
        launchedAt: L + 40 * H,
        rows: [
          [0, "dev3", "b", 100, 1],
          [100, "f1", "b", 10, 1],
          [110, "f2", "b", 10, 1],
          [120, "f3", "b", 10, 1],
          [5 * 3600, "f3", "s", 8, 1],
        ],
      },
    ];
    const { f } = featuresAt(specs, "0xc", L + 46 * H);
    expect(f.finderBuyers).toBe(3); // f3 still holds 2 tokens
    expect(f.finderSellers6h).toBe(1);
  });

  it("sniper share of first hour buy volume", () => {
    const flip = (addr: string): Spec => ({
      address: addr,
      rows: [
        [0, "dev", "b", 100, 1],
        [5, "sn", "b", 100, 1],
        [300, "sn", "s", 100, 1],
      ],
    });
    const target: Spec = {
      address: "0xt",
      launchedAt: L + 10 * H,
      rows: [
        [0, "dev", "b", 100, 1],
        [5, "sn", "b", 100, 1],
        [600, "z", "b", 100, 1],
      ],
    };
    const { f } = featuresAt([flip("0x1"), flip("0x2"), flip("0x3"), target], "0xt", L + 13 * H);
    expect(f.sniperEarlyShare).toBeCloseTo(100 / 300, 6);
  });

  it("bundle share of supply", () => {
    const { f } = featuresAt(
      [
        {
          address: "0xa",
          supply: 1000,
          creator: "dev",
          rows: [
            [0, "dev", "b", 100, 1],
            [10, "b1", "b", 50, 1],
            [11, "b2", "b", 50, 1],
            [12, "b3", "b", 20, 1],
            [200, "x", "b", 50, 1],
            [300, "b1", "b", 30, 1],
          ],
        },
      ],
      "0xa",
      L + H,
      undefined,
      [["b1", "boss", -600, 1], ["b2", "boss", -500, 1], ["b3", "boss", -400, 1]],
    );
    // b1 50 + 30, b2 50, b3 20 of a 1000 supply.
    expect(f.bundleShare).toBeCloseTo(0.15, 6);
  });

  it("flags a clone of an older, bigger coin", () => {
    const { f } = featuresAt(
      [
        { address: "0xold", symbol: "PEPE", launchedAt: L - 50 * H, rows: [[0, "a", "b", 10, 5]] },
        { address: "0xnew", symbol: "pepe", rows: [[0, "b", "b", 10, 1]] },
      ],
      "0xnew",
      L + H,
    );
    expect(f.cloneOf).toBe("PEPE");
  });

  it("drawdown from the peak since entry uses closed hourly closes", () => {
    const rows: Spec["rows"] = [
      [0, "dev", "b", 100, 1],
      [3600, "a", "b", 10, 2],
      [7200, "b", "b", 10, 4],
      [3 * 3600 + 5, "c", "s", 10, 1.5],
    ];
    const { f } = featuresAt([{ address: "0xa", rows, candles: true }], "0xa", L + 4 * H, {
      t: L + H,
      price: 2,
      creatorHeld: 0,
    });
    expect(f.drawdownFromPeak).toBeCloseTo(1 - 1.5 / 4, 6);
    expect(f.changeSinceEntry).toBeCloseTo(-0.25, 6);
  });
});

describe("no lookahead", () => {
  const specs: Spec[] = [
    { address: "0xa", rows: runnerRows(["f1", "f2", "s1"]), candles: true },
    { address: "0xb", rows: runnerRows(["f1", "f2"]), candles: true },
    {
      address: "0xc",
      creator: "dev",
      launchedAt: L + 30 * H,
      candles: true,
      rows: [
        [0, "dev", "b", 100, 1],
        [3, "b1", "b", 50, 1.1],
        [4, "b2", "b", 50, 1.2],
        [60, "f1", "b", 10, 1.3],
        [3600, "f2", "b", 10, 1.5],
        [4 * 3600, "q", "b", 10, 3],
        [8 * 3600, "f1", "s", 10, 2],
        [20 * 3600, "dev", "s", 50, 1],
        [30 * 3600, "r", "b", 10, 40],
      ],
    },
  ];

  for (const hours of [31, 33, 36, 40, 50, 55, 62, 70]) {
    it(`features at hour ${hours} match with and without later data`, () => {
      const T = L + hours * H;
      const full = featuresAt(specs, "0xc", T).f;
      const cut = featuresAt(truncate(specs, T), "0xc", T).f;
      expect(cut).toEqual(full);
    });
  }

  it("wallet classes match with and without later data", () => {
    for (const hours of [10, 26, 29, 31, 60]) {
      const T = L + hours * H;
      const a = build(specs);
      const b = build(truncate(specs, T));
      const Wa = new WalletIndex(a.coins, P, a.ids.size);
      const Wb = new WalletIndex(b.coins, P, b.ids.size);
      Wa.advanceTo(T);
      Wb.advanceTo(T);
      for (const name of a.ids.list) {
        const ia = a.ids.get(name)!;
        const ib = b.ids.get(name);
        expect(Wa.isFinder(ia)).toBe(ib === undefined ? false : Wb.isFinder(ib));
        expect(Wa.isSniper(ia)).toBe(ib === undefined ? false : Wb.isSniper(ib));
      }
      for (const c of a.coins) expect(Wa.isRunner(c.pos, T)).toBe(Wb.isRunner(c.pos, T));
    }
  });

  it("core facts ignore later trades", () => {
    const T = L + 40 * H;
    const a = build(specs).coins[2];
    const b = build(truncate(specs, T)).coins[2];
    expect(coreFacts(b, T)).toEqual(coreFacts(a, T));
  });
});
