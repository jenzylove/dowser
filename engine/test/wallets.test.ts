import { describe, expect, it } from "vitest";
import { withParams } from "../src/params.ts";
import { WalletIndex, creatorLinked, runnerInfo } from "../src/wallets.ts";
import { type FundRow, H, L, type Spec, S, build, fundingOf, runnerRows } from "./fixtures.ts";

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

  it("a pump and dump inside hour one is not a runner", () => {
    const rows: Spec["rows"] = [
      [0, "dev", "b", 1, 0.1],
      [600, "a", "b", 1, 5],
      [1800, "b", "b", 1, 0.2],
    ];
    const { coins } = build([{ address: "0xa", rows }]);
    const r = runnerInfo(coins[0], P);
    expect(r.h1Price).toBe(0.2);
    expect(r.runnerAt).toBe(Infinity);
  });

  it("the same coin rising 10x after hour one is a runner, at that trade", () => {
    const rows: Spec["rows"] = [
      [0, "dev", "b", 1, 0.1],
      [600, "a", "b", 1, 5],
      [1800, "b", "b", 1, 0.2],
      [7200, "c", "b", 1, 2.5],
    ];
    const { coins } = build([{ address: "0xa", rows }]);
    expect(runnerInfo(coins[0], P).runnerAt).toBe(L + 7200 * 1000);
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
  // Five early buyers; who funded whom is set per test.
  const launch: Spec = {
    address: "0xa",
    creator: "dev",
    rows: [
      [0, "dev", "b", 100, 1, 500],
      [10, "b1", "b", 50, 1],
      [20, "b2", "b", 50, 1],
      [30, "b3", "b", 50, 1],
      [40, "b4", "b", 50, 1],
      [50, "x", "b", 50, 1],
      [700, "late", "b", 50, 1],
    ],
  };

  function at(rows: FundRow[], T: number, over = {}) {
    const { coins, ids } = build([launch]);
    const funding = fundingOf(rows, ids);
    const W = new WalletIndex(coins, withParams(over), ids.size, funding);
    W.advanceTo(T);
    const names = (ws: Iterable<number>) => [...ws].map((w) => ids.list[w]).sort();
    return { W, ids, names, bundle: names(W.bundleWallets(0)), creator: names(W.creatorGroup(0)) };
  }

  it("groups early buyers funded by the same wallet", () => {
    const r = at([["b1", "boss", -3600, 1], ["b2", "boss", -3500, 1], ["b3", "boss", -3400, 1]], L + H);
    expect(r.bundle).toEqual(["b1", "b2", "b3"]);
    const g = r.W.bundleGroups(0);
    expect(g.length).toBe(1);
    expect(r.ids.list[g[0].funder]).toBe("boss");
  });

  it("ignores money from contracts", () => {
    const r = at([["b1", "router", -3600, 1, true], ["b2", "router", -3500, 1, true], ["b3", "router", -3400, 1, true]], L + H);
    expect(r.bundle).toEqual([]);
  });

  it("ignores busy service wallets", () => {
    const busy: FundRow[] = [
      ["b1", "solver", -3600, 1, false, undefined, 11_000],
      ["b2", "solver", -3500, 1, false, undefined, 11_001],
      ["b3", "solver", -3400, 1, false, undefined, 11_002],
    ];
    expect(at(busy, L + H).bundle).toEqual([]);
  });

  it("needs at least BUNDLE_MIN_GROUP wallets", () => {
    const r = at([["b1", "boss", -3600, 1], ["b2", "boss", -3500, 1]], L + H);
    expect(r.bundle).toEqual([]);
  });

  it("ignores funding that lands after the buy", () => {
    // b3 is paid 10 seconds after it bought: that cannot be what it bought with.
    const r = at([["b1", "boss", -3600, 1], ["b2", "boss", -3500, 1], ["b3", "boss", 40, 1]], L + H);
    expect(r.bundle).toEqual([]);
  });

  it("is not known before the group's third member has bought", () => {
    const rows: FundRow[] = [["b1", "boss", -3600, 1], ["b2", "boss", -3500, 1], ["b3", "boss", -3400, 1]];
    expect(at(rows, L + 25 * S).bundle).toEqual([]);
    expect(at(rows, L + 30 * S).bundle).toEqual(["b1", "b2", "b3"]);
  });

  it("ignores funding older than the window and dust", () => {
    const old = at([["b1", "boss", -30 * 3600, 1], ["b2", "boss", -3500, 1], ["b3", "boss", -3400, 1]], L + H);
    expect(old.bundle).toEqual([]);
    const dust = at([["b1", "boss", -3600, 0.001], ["b2", "boss", -3500, 1], ["b3", "boss", -3400, 1]], L + H);
    expect(dust.bundle).toEqual([]);
  });

  it("counts the funder when it also bought early", () => {
    const r = at([["b2", "b1", -3500, 1], ["b3", "b1", -3400, 1]], L + H);
    expect(r.bundle).toEqual(["b1", "b2", "b3"]);
  });

  it("links wallets sent the coin itself by one wallet", () => {
    const r = at([["b1", "boss", 5, 0, false, "0xa"], ["b2", "boss", 15, 0, false, "0xa"], ["b3", "boss", 25, 0, false, "0xa"]], L + H);
    expect(r.bundle).toEqual(["b1", "b2", "b3"]);
    const other = at([["b1", "boss", 5, 0, false, "0xb"], ["b2", "boss", 15, 0, false, "0xb"], ["b3", "boss", 25, 0, false, "0xb"]], L + H);
    expect(other.bundle).toEqual([]);
  });

  it("stops linking through a hub once it has funded enough early buyers", () => {
    const rows: FundRow[] = [["b1", "hub", -3600, 1], ["b2", "hub", -3500, 1], ["b3", "hub", -3400, 1], ["b4", "hub", -3300, 1]];
    expect(at(rows, L + H, { BUNDLE_HUB_WALLETS: 4 }).bundle).toEqual([]);
    expect(at(rows, L + 35 * S, { BUNDLE_HUB_WALLETS: 4 }).bundle).toEqual(["b1", "b2", "b3"]);
  });

  it("marks early buyers funded by the creator as creator linked", () => {
    const rows: FundRow[] = [["b2", "dev", -600, 2]];
    expect(at(rows, L + 15 * S).creator).toEqual(["dev"]);
    expect(at(rows, L + 20 * S).creator).toEqual(["b2", "dev"]);
  });

  it("does not let late buyers in", () => {
    const r = at([["b1", "boss", -3600, 1], ["b2", "boss", -3500, 1], ["late", "boss", 600, 1]], L + H);
    expect(r.bundle).toEqual([]);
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
