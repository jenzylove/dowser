import { describe, expect, it } from "vitest";
import { withParams } from "../src/params.ts";
import { WalletIndex, bundleMembers, creatorLinked, firstTrades, runnerInfo } from "../src/wallets.ts";
import { H, L, type Spec, S, build, runnerRows } from "./fixtures.ts";

const P = withParams();

function index(specs: Spec[]) {
  const { coins, ids } = build(specs);
  return { W: new WalletIndex(coins, P, ids.size), coins, ids };
}

describe("runner", () => {
  it("is a runner once price is 10x hour one and market cap is high enough", () => {
    const { coins } = build([{ address: "0xa", rows: runnerRows(["f1"], 20, 5) }]);
    const r = runnerInfo(coins[0], P);
    expect(r.h1Price).toBe(1);
    expect(r.runnerAt).toBe(L + 5 * H);
  });

  it("is not a runner at 8x", () => {
    const { coins } = build([{ address: "0xa", rows: runnerRows(["f1"], 8, 5) }]);
    expect(runnerInfo(coins[0], P).runnerAt).toBe(Infinity);
  });

  it("is not a runner when market cap stays under the minimum", () => {
    // 20x but supply so small that market cap is 20 * 10 = 200 HYPE.
    const { coins } = build([{ address: "0xa", supply: 10, rows: runnerRows(["f1"], 20, 5) }]);
    expect(runnerInfo(coins[0], P).runnerAt).toBe(Infinity);
  });

  it("cannot be a runner before hour one is known", () => {
    const rows: Spec["rows"] = [
      [0, "dev", "b", 1, 0.1],
      [600, "a", "b", 1, 5],
      [1800, "b", "b", 1, 0.2],
    ];
    const { coins } = build([{ address: "0xa", rows }]);
    const r = runnerInfo(coins[0], P);
    expect(r.h1Price).toBe(0.2);
    expect(r.runnerAt).toBe(L + H);
  });
});

describe("finder", () => {
  const specs: Spec[] = [
    { address: "0xa", rows: runnerRows(["f1", "f2"]) },
    { address: "0xb", rows: runnerRows(["f1", "f2"]) },
  ];

  it("needs early holds in two runners", () => {
    const { W, ids } = index(specs);
    W.advanceTo(L + 30 * H);
    expect(W.isFinder(ids.get("f1")!)).toBe(true);
    expect(W.finderRunnerCount(ids.get("f1")!)).toBe(2);
  });

  it("is not a finder before the 24 hour hold is proven", () => {
    const { W, ids } = index(specs);
    W.advanceTo(L + 20 * H);
    expect(W.isFinder(ids.get("f1")!)).toBe(false);
  });

  it("does not count a wallet that sold more than half within 24 hours", () => {
    const a = runnerRows(["f1", "f2"]);
    a.push([7200, "f2", "s", 60, 2]);
    const { W, ids } = index([{ address: "0xa", rows: a }, specs[1]]);
    W.advanceTo(L + 30 * H);
    expect(W.isFinder(ids.get("f1")!)).toBe(true);
    expect(W.isFinder(ids.get("f2")!)).toBe(false);
  });

  it("does not count a buy after the price reached 3x hour one", () => {
    const mk = (): Spec["rows"] => [
      [0, "dev", "b", 1000, 1],
      [3600, "x1", "b", 10, 1],
      [4000, "x2", "b", 10, 3.5],
      [4100, "late", "b", 10, 3.6],
      [5 * 3600, "x3", "b", 10, 20],
    ];
    const { W, ids } = index([
      { address: "0xa", rows: mk() },
      { address: "0xb", rows: mk() },
    ]);
    W.advanceTo(L + 40 * H);
    expect(W.isFinder(ids.get("late")!)).toBe(false);
    expect(W.isFinder(ids.get("x1")!)).toBe(true);
  });

  it("does not count a buy after the early hours", () => {
    const mk = (): Spec["rows"] => [
      [0, "dev", "b", 1000, 1],
      [3600, "x1", "b", 10, 1],
      [7 * 3600, "slow", "b", 10, 1.2],
      [9 * 3600, "x3", "b", 10, 20],
    ];
    const { W, ids } = index([
      { address: "0xa", rows: mk() },
      { address: "0xb", rows: mk() },
    ]);
    W.advanceTo(L + 40 * H);
    expect(W.isFinder(ids.get("slow")!)).toBe(false);
  });

  it("never credits the creator group", () => {
    const { W, ids } = index(specs.map((s) => ({ ...s, creator: "f1" })));
    W.advanceTo(L + 40 * H);
    expect(W.isFinder(ids.get("f1")!)).toBe(false);
  });
});

describe("sniper", () => {
  const flip = (addr: string, sold: number, at = 600): Spec => ({
    address: addr,
    rows: [
      [0, "dev", "b", 100, 1],
      [5, "sn", "b", 100, 1.1],
      [at, "sn", "s", sold, 1.2],
    ],
  });

  it("flipped in 3 coins is a sniper", () => {
    const { W, ids } = index([flip("0xa", 90), flip("0xb", 90), flip("0xc", 90)]);
    W.advanceTo(L + 2 * H);
    expect(W.isSniper(ids.get("sn")!)).toBe(true);
  });

  it("selling half is not a flip", () => {
    const { W, ids } = index([flip("0xa", 50), flip("0xb", 50), flip("0xc", 50)]);
    W.advanceTo(L + 2 * H);
    expect(W.isSniper(ids.get("sn")!)).toBe(false);
  });

  it("selling after the flip window is not a flip", () => {
    const { W, ids } = index([flip("0xa", 90, 3600), flip("0xb", 90, 3600), flip("0xc", 90, 3600)]);
    W.advanceTo(L + 2 * H);
    expect(W.isSniper(ids.get("sn")!)).toBe(false);
  });

  it("needs flips to be at least half of its early buys", () => {
    const hold = (addr: string): Spec => ({ address: addr, rows: [[0, "dev", "b", 100, 1], [5, "sn", "b", 100, 1.1]] });
    const { W, ids } = index([
      flip("0xa", 90),
      flip("0xb", 90),
      flip("0xc", 90),
      hold("0xd"),
      hold("0xe"),
      hold("0xf"),
      hold("0x1"),
    ]);
    W.advanceTo(L + 2 * H);
    expect(W.isSniper(ids.get("sn")!)).toBe(false);
  });

  it("is not known before the flip window closes", () => {
    const { W, ids } = index([flip("0xa", 90, 100), flip("0xb", 90, 100), flip("0xc", 90, 100)]);
    W.advanceTo(L + 10 * 60 * S);
    expect(W.isSniper(ids.get("sn")!)).toBe(false);
    W.advanceTo(L + 40 * 60 * S);
    expect(W.isSniper(ids.get("sn")!)).toBe(true);
  });
});

describe("bundle", () => {
  it("groups fresh wallets whose first trade lands within the window", () => {
    const { coins, ids } = build([
      { address: "0xold", launchedAt: L - 48 * H, rows: [[0, "veteran", "b", 10, 1]] },
      {
        address: "0xa",
        rows: [
          [0, "dev", "b", 100, 1],
          [10, "b1", "b", 50, 1],
          [11, "b2", "b", 50, 1],
          [12, "veteran", "b", 50, 1],
          [30, "solo", "b", 50, 1],
          [700, "late1", "b", 50, 1],
          [701, "late2", "b", 50, 1],
        ],
      },
    ]);
    const first = firstTrades(coins, ids.size);
    const m = bundleMembers(coins[1], P, first, new Set([ids.get("dev")!]));
    expect([...m.keys()].map((w) => ids.list[w]).sort()).toEqual(["b1", "b2"]);
    expect(m.get(ids.get("b1")!)).toBe(L + 11 * S);
  });

  it("4 seconds apart is not a bundle", () => {
    const { coins, ids } = build([
      { address: "0xa", rows: [[0, "dev", "b", 100, 1], [10, "b1", "b", 50, 1], [14, "b2", "b", 50, 1]] },
    ]);
    const m = bundleMembers(coins[0], P, firstTrades(coins, ids.size), new Set());
    expect(m.size).toBe(0);
  });
});

describe("creator linked", () => {
  it("is the creator plus buyers in the creator's first block", () => {
    const { coins, ids } = build([
      {
        address: "0xa",
        creator: "dev",
        rows: [
          [0, "dev", "b", 100, 1, 500],
          [0, "pal", "b", 100, 1, 500],
          [1, "next", "b", 100, 1, 501],
        ],
      },
    ]);
    const l = creatorLinked(coins[0]);
    expect([...l.wallets].map((w) => ids.list[w]).sort()).toEqual(["dev", "pal"]);
  });
});
