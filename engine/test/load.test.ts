import { describe, expect, it } from "vitest";
import { compact, isHypeQuoted } from "../src/load.ts";
import { WalletIds } from "../src/types.ts";

const meta = {
  address: "0xAAA",
  symbol: "TST",
  creator: "0xC0",
  launchedAt: 1_000_000,
  supply: "1000000000000000000000000000",
  totalFeePips: 30000,
  quote: { symbol: "HYPE", native: true },
};

const trade = (o: Record<string, unknown>) => ({
  block: 1,
  logIndex: 0,
  t: 1_000_000,
  sender: "0xS",
  trader: "0xS",
  isBuy: true,
  quoteAmount: "1000000000000000000",
  tokenAmount: "2000000000000000000",
  price: "0.5",
  ...o,
});

describe("load", () => {
  it("keeps only HYPE quoted coins", () => {
    expect(isHypeQuoted(meta)).toBe(true);
    expect(isHypeQuoted({ ...meta, quote: { symbol: "KNTQ", native: false } })).toBe(false);
  });

  it("converts units, keeps chain order, drops trades after the end", () => {
    const ids = new WalletIds();
    const c = compact(
      {
        pulledAt: 0,
        meta,
        trades: [trade({ block: 2, t: 1_002_000 }), trade({ block: 1 }), trade({ block: 9, t: 9_999_999 })],
        candles: [{ t: 0, close: "0.4" }],
      },
      ids,
      0,
      5_000_000,
    );
    expect(c.n).toBe(2);
    expect(c.block[0]).toBe(1);
    expect(c.q[0]).toBeCloseTo(1, 12);
    expect(c.a[0]).toBeCloseTo(2, 12);
    expect(c.supply).toBe(1e9);
    expect(c.feeFrac).toBeCloseTo(0.03, 12);
  });

  it("books the creator's own trades to the creator even when the trader field is the pool manager", () => {
    const ids = new WalletIds();
    const c = compact(
      { pulledAt: 0, meta, trades: [trade({ sender: "0xc0", trader: "0xPOOL" }), trade({ logIndex: 1 })], candles: [] },
      ids,
      0,
      5_000_000,
    );
    expect(ids.list[c.w[0]]).toBe("0xc0");
    expect(ids.list[c.w[1]]).toBe("0xs");
  });
});
