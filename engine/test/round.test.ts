import { describe, expect, it } from "vitest";
import type { CoreFacts, Features } from "../src/features.ts";
import { withParams } from "../src/params.ts";
import { type EngineState, type RoundInput, emptyState, runRound } from "../src/round.ts";
import { coreFail, rankRising, risingGateFails, risingScore } from "../src/select.ts";
import { WHYPE, buildTargets, cappedSplit, risingAssigned, turnover } from "../src/weights.ts";

const P = withParams();
const T0 = Date.UTC(2026, 10, 20);

// A Rising candidate that passes every gate.
function feat(address: string, over: Partial<Features> = {}): Features {
  return {
    address,
    symbol: address.toUpperCase(),
    T: T0,
    ageH: 10,
    price: 1e-7,
    buyers6h: 60,
    buyers24h: 120,
    holdersAtT: 150,
    holderGrowth24h: 100,
    creatorSoldFrac: 0,
    creatorHeld: 1e6,
    creatorSoldSinceEntry: 0,
    top10Share: 0.3,
    finderBuyers: 3,
    finderSellers6h: 0,
    sniperEarlyShare: 0.1,
    bundleShare: 0.02,
    washShare: 0.2,
    cloneOf: null,
    mcapHype: 400,
    feeFrac: 0.01,
    vol24hHype: 200,
    drawdownFromPeak: 0,
    changeSinceEntry: 0,
    volSinceLaunch: 800,
    priceVsFirst: 1,
    ...over,
  };
}

function core(address: string, over: Partial<CoreFacts> = {}): CoreFacts {
  return {
    address,
    symbol: address.toUpperCase(),
    ageD: 10,
    price: 1e-6,
    buyersByDay: [50, 50, 50],
    mcapHype: 1000,
    feeFrac: 0.01,
    vol24hHype: 500,
    ...over,
  };
}

function input(over: Partial<RoundInput>): RoundInput {
  return {
    T: T0,
    state: emptyState(),
    held: new Map([[WHYPE, 1]]),
    memberFeatures: new Map(),
    core: [],
    rising: [],
    P,
    ...over,
  };
}

describe("gates", () => {
  it("a clean candidate passes", () => {
    expect(risingGateFails(feat("a"), P)).toEqual([]);
  });

  const cases: [string, Partial<Features>][] = [
    ["age", { ageH: 1 }],
    ["age", { ageH: 80 }],
    ["buyers6h", { buyers6h: 24 }],
    ["creatorSold", { creatorSoldFrac: 0.6 }],
    ["top10", { top10Share: 0.7 }],
    ["bundle", { bundleShare: 0.2 }],
    ["sniper", { sniperEarlyShare: 0.5 }],
    ["wash", { washShare: 0.9 }],
    ["clone", { cloneOf: "PEPE" }],
    ["mcap", { mcapHype: 100 }],
  ];
  for (const [gate, over] of cases) {
    it(`fails the ${gate} gate`, () => {
      const fails = risingGateFails(feat("a", over), P);
      expect(fails.map((f) => f.gate)).toEqual([gate]);
      expect(fails[0].why).not.toMatch(/[-\u2010-\u2015]/);
    });
  }

  it("score rewards finders and growth, punishes snipers and bundles", () => {
    const s = risingScore(feat("a", { finderBuyers: 4, holderGrowth24h: 40, sniperEarlyShare: 0.2, bundleShare: 0.1 }), P);
    expect(s).toBeCloseTo(4 + 2 - 1 - 1, 9);
  });

  it("ranks passing candidates by score", () => {
    const r = rankRising([feat("a", { finderBuyers: 1 }), feat("b", { finderBuyers: 9 }), feat("c", { top10Share: 0.9 })], P);
    expect(r.map((x) => x.f.address)).toEqual(["b", "a"]);
  });

  it("core rules", () => {
    expect(coreFail(core("x"), P)).toBeNull();
    expect(coreFail(core("x", { ageD: 2 }), P)).toMatch(/days old/);
    expect(coreFail(core("x", { buyersByDay: [50, 10, 50] }), P)).toMatch(/buyers/);
    expect(coreFail(core("x", { mcapHype: 100 }), P)).toMatch(/market cap/);
  });
});

describe("weights", () => {
  it("capped split hands extra to the others and returns leftover", () => {
    const { w, left } = cappedSplit(new Map([["a", 100], ["b", 1], ["c", 1]]), 0.6, 0.15);
    expect(w.get("a")).toBeCloseTo(0.15, 9);
    expect(w.get("b")).toBeCloseTo(0.15, 9);
    expect(w.get("c")).toBeCloseTo(0.15, 9);
    expect(left).toBeCloseTo(0.15, 9);
  });

  it("core weights follow the square root of market cap", () => {
    const t = buildTargets(new Map(), new Map([["a", 400], ["b", 100]]), withParams({ ANY_CAP: 1 }));
    expect(t.get("a")! / t.get("b")!).toBeCloseTo(2, 9);
    expect(t.get("a")! + t.get("b")!).toBeCloseTo(0.6, 9);
    expect(t.get(WHYPE)).toBeCloseTo(0.4, 9);
  });

  it("probation then growth up to the cap", () => {
    expect(risingAssigned(0, P)).toBeCloseTo(0.02, 9);
    expect(risingAssigned(1, P)).toBeCloseTo(0.04, 9);
    expect(risingAssigned(10, P)).toBeCloseTo(0.08, 9);
  });

  it("turnover is half the sum of absolute changes", () => {
    expect(turnover(new Map([["a", 0.5], [WHYPE, 0.5]]), new Map([["b", 0.5], [WHYPE, 0.5]]))).toBeCloseTo(0.5, 9);
  });
});

describe("rounds", () => {
  it("fills Core and enters Rising at probation", () => {
    const out = runRound(input({ core: [core("c1"), core("c2")], rising: [feat("r1")] }));
    expect(out.emitted).toBe(true);
    expect(out.adds.sort()).toEqual(["c1", "c2", "r1"]);
    expect(out.targets.get("r1")).toBeCloseTo(P.PROBATION_W, 9);
    const line = out.recipe.find((l) => l.address === "r1")!;
    expect(line.reason).toBe("In: 3 finders hold, 60 buyers in 6 hours, 100 new holders in a day.");
    for (const l of out.recipe) expect(l.reason).not.toMatch(/[-\u2010-\u2015]/);
  });

  function afterEntry(): { state: EngineState; held: Map<string, number> } {
    const out = runRound(input({ core: [core("c1")], rising: [feat("r1")] }));
    return { state: out.state, held: out.targets };
  }

  it("grows a Rising coin each round its evidence holds", () => {
    let { state, held } = afterEntry();
    const seen: number[] = [];
    for (let k = 0; k < 4; k++) {
      const out = runRound(
        input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1")]]) }),
      );
      state = out.state;
      if (out.emitted) held = out.targets;
      seen.push(state.members.get("r1")!.goodRounds);
    }
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(held.get("r1")).toBeCloseTo(P.RISING_CAP, 9);
  });

  it("does not grow when finders sell or buyers thin out", () => {
    const { state, held } = afterEntry();
    const out = runRound(
      input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1", { buyers6h: 12 })]]) }),
    );
    expect(out.state.members.get("r1")!.goodRounds).toBe(0);
  });

  it("skips a round when turnover is too small", () => {
    const { state, held } = afterEntry();
    const out = runRound(
      input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1")]]) }),
    );
    // Growth of 2 points is under the 5 point turnover line.
    expect(out.turnover).toBeLessThan(P.MIN_TURNOVER);
    expect(out.emitted).toBe(false);
    expect(out.recipe).toEqual([]);
  });

  it("holds back a small add when turnover is too small", () => {
    const { state, held } = afterEntry();
    const out = runRound(
      input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1")]]), rising: [feat("r2")] }),
    );
    expect(out.emitted).toBe(false);
    expect(out.waiting).toEqual(["r2"]);
    expect(out.state.members.has("r2")).toBe(false);
  });

  it("trims a coin that grew past the cap", () => {
    const { state } = afterEntry();
    const held = new Map([["c1", 0.4], ["r1", 0.3], [WHYPE, 0.3]]);
    const out = runRound(input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1")]]) }));
    expect(out.emitted).toBe(true);
    expect(out.targets.get("r1")).toBeCloseTo(P.ANY_CAP, 9);
    const line = out.recipe.find((l) => l.address === "r1")!;
    expect(line.action).toBe("trim");
    expect(line.reason).toBe("Trim: grew to 30%, cut back to the 15% cap.");
  });

  it("keeps a Rising coin's gains below the cap", () => {
    const { state } = afterEntry();
    const held = new Map([["c1", 0.6], ["r1", 0.11], [WHYPE, 0.29]]);
    const out = runRound(input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1")]]) }));
    expect(out.emitted ? out.targets.get("r1") : held.get("r1")).toBeCloseTo(0.11, 9);
  });

  const drops: [string, Partial<Features>, RegExp][] = [
    ["finders selling", { finderSellers6h: 3 }, /^Out: 3 finders sold in the last 6 hours\.$/],
    ["buyers drying up", { buyers6h: 5 }, /^Out: only 5 buyers in the last 6 hours\.$/],
    ["drawdown", { drawdownFromPeak: 0.6 }, /^Out: down 60% from its peak since entry\.$/],
    ["creator selling", { creatorSoldSinceEntry: 0.3 }, /^Out: the creator group sold 30% of its holding since entry\.$/],
    ["a gate failing", { top10Share: 0.8 }, /^Out: the top 10 wallets hold 80% of what wallets hold\.$/],
  ];
  for (const [name, over, re] of drops) {
    it(`drops on ${name}, even when turnover is small`, () => {
      const { state, held } = afterEntry();
      const out = runRound(
        input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1", over)]]) }),
      );
      expect(out.emitted).toBe(true);
      expect(out.drops).toEqual(["r1"]);
      expect(out.outs[0].reason).toMatch(re);
      expect(out.targets.has("r1")).toBe(false);
    });
  }

  it("a member below the entry buyer gate but above the drop line stays", () => {
    const { state, held } = afterEntry();
    const out = runRound(
      input({ state, held, core: [core("c1")], memberFeatures: new Map([["r1", feat("r1", { buyers6h: 15 })]]) }),
    );
    expect(out.drops).toEqual([]);
    expect(out.state.members.has("r1")).toBe(true);
  });

  it("graduates a Rising coin that meets the Core rules", () => {
    const { state, held } = afterEntry();
    const out = runRound(
      input({
        state,
        held,
        core: [core("c1"), core("r1", { vol24hHype: 900 })],
        memberFeatures: new Map([["r1", feat("r1")]]),
      }),
    );
    expect(out.state.members.get("r1")!.layer).toBe("core");
  });

  it("drops a Core coin that loses its daily buyers", () => {
    const { state, held } = afterEntry();
    const out = runRound(
      input({
        state,
        held,
        core: [core("c1", { buyersByDay: [5, 50, 50] })],
        memberFeatures: new Map([["r1", feat("r1")]]),
      }),
    );
    expect(out.drops).toContain("c1");
    expect(out.outs.find((o) => o.address === "c1")!.reason).toBe("Out: only 5 buyers on one of the last 3 days.");
  });

  it("never holds more than 16 coins", () => {
    const cores = Array.from({ length: 20 }, (_, i) => core(`c${i}`, { vol24hHype: 1000 - i }));
    const rising = Array.from({ length: 10 }, (_, i) => feat(`r${i}`));
    const out = runRound(input({ core: cores, rising }));
    expect(out.state.members.size).toBe(16);
    let sum = 0;
    for (const w of out.targets.values()) sum += w;
    expect(sum).toBeCloseTo(1, 9);
  });
});

describe("fee gate", () => {
  it("keeps a 5% fee coin out of Rising and Core, lets 3% in", () => {
    expect(risingGateFails(feat("a", { feeFrac: 0.05 }), P).map((g) => g.gate)).toContain("fee");
    expect(risingGateFails(feat("a", { feeFrac: 0.03 }), P).map((g) => g.gate)).not.toContain("fee");
    expect(coreFail(core("b", { feeFrac: 0.1 }), P)).toMatch(/pool fee/);
    expect(coreFail(core("b", { feeFrac: 0.02 }), P)).toBeNull();
  });
});

describe("early trading gate", () => {
  it("lets a busy coin at a flat price in, keeps out a quiet one and a pumped one", () => {
    const Q = withParams({ G_MIN_VOL_LAUNCH: 300, G_MAX_PRICE_VS_FIRST: 1.2 });
    expect(risingGateFails(feat("a", { volSinceLaunch: 800, priceVsFirst: 1.1 }), Q)).toEqual([]);
    expect(risingGateFails(feat("a", { volSinceLaunch: 120 }), Q).map((g) => g.gate)).toContain("volume");
    expect(risingGateFails(feat("a", { priceVsFirst: 3 }), Q).map((g) => g.gate)).toContain("pumped");
    // never applied to a coin already held
    expect(risingGateFails(feat("a", { volSinceLaunch: 0, priceVsFirst: 50 }), Q, true).map((g) => g.gate)).not.toContain("pumped");
  });
});
