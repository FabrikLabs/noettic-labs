import { describe, expect, it } from "vitest";
import { decide, floorCents, trendAverage } from "../src/lib/strategy";

const flat = (price: number, days = 60) => Array(days).fill(price);
const base = {
  symbols: ["AAA", "BBB"],
  positions: {},
  cooldownUntil: {},
  today: "2026-11-13",
};

describe("trendAverage", () => {
  it("needs 50 days of history", () => {
    expect(trendAverage(flat(100, 49))).toBeNull();
    expect(trendAverage(flat(100, 50))).toBe(100);
  });
  it("uses only the latest 50 days", () => {
    expect(trendAverage([...flat(1, 30), ...flat(100, 50)])).toBe(100);
  });
});

describe("decide", () => {
  it("buys funds that are clearly above their average, one equal part each", () => {
    const actions = decide({
      ...base,
      closes: { AAA: flat(100), BBB: flat(100) },
      prices: { AAA: 105, BBB: 100.5 },
      cash: 10,
    });
    expect(actions).toEqual([{ type: "buy", symbol: "AAA", notional: 5, price: 105, average: 100 }]);
  });

  it("stays in cash when nothing is trending up", () => {
    expect(decide({ ...base, closes: { AAA: flat(100), BBB: flat(100) }, prices: { AAA: 95, BBB: 99 }, cash: 10 })).toEqual([]);
  });

  it("skips funds without enough history", () => {
    expect(decide({ ...base, closes: { AAA: flat(100, 20), BBB: [] }, prices: { AAA: 200, BBB: 200 }, cash: 10 })).toEqual([]);
  });

  it("never plans an order below the $1 minimum", () => {
    expect(decide({ ...base, closes: { AAA: flat(100), BBB: flat(100) }, prices: { AAA: 105, BBB: 105 }, cash: 1.5 })).toEqual([]);
  });

  it("sells when the trend turns down", () => {
    const actions = decide({
      ...base,
      closes: { AAA: flat(100), BBB: flat(100) },
      prices: { AAA: 98, BBB: 100 },
      positions: { AAA: { qty: 0.05, entryPrice: 99 } },
      cash: 0,
    });
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ type: "sell", symbol: "AAA", qty: 0.05, reason: "trend_down" });
  });

  it("sells at the loss limit even if the trend is still up", () => {
    const actions = decide({
      ...base,
      closes: { AAA: flat(50), BBB: flat(100) },
      prices: { AAA: 91, BBB: 100 },
      positions: { AAA: { qty: 1, entryPrice: 100 } },
      cash: 0,
    });
    expect(actions[0]).toMatchObject({ type: "sell", symbol: "AAA", reason: "loss_limit" });
    // ...and does not buy the same fund straight back.
    expect(actions.filter((a) => a.type === "buy" && a.symbol === "AAA")).toEqual([]);
  });

  it("holds a fund that is still trending up", () => {
    expect(
      decide({
        ...base,
        closes: { AAA: flat(100), BBB: flat(100) },
        prices: { AAA: 104, BBB: 100 },
        positions: { AAA: { qty: 0.05, entryPrice: 103 } },
        cash: 0,
      }),
    ).toEqual([]);
  });

  it("waits out the cooldown after a loss-limit sale", () => {
    const input = { ...base, closes: { AAA: flat(100), BBB: flat(100) }, prices: { AAA: 105, BBB: 100 }, cash: 10 };
    expect(decide({ ...input, cooldownUntil: { AAA: "2026-11-20" } })).toEqual([]);
    expect(decide({ ...input, cooldownUntil: { AAA: "2026-11-13" } })).toHaveLength(1);
  });

  it("reuses money from a sale for a buy on the same day", () => {
    const actions = decide({
      ...base,
      closes: { AAA: flat(100), BBB: flat(100) },
      prices: { AAA: 90, BBB: 105 },
      positions: { AAA: { qty: 0.1, entryPrice: 100 } },
      cash: 0,
    });
    expect(actions.map((a) => a.type)).toEqual(["sell", "buy"]);
    expect(actions[1]).toMatchObject({ symbol: "BBB", notional: 4.5 });
  });

  it("never plans to spend more than the cash available", () => {
    const actions = decide({
      symbols: ["AAA", "BBB", "CCC"],
      positions: { CCC: { qty: 1, entryPrice: 100 } },
      cooldownUntil: {},
      today: "2026-11-13",
      closes: { AAA: flat(100), BBB: flat(100), CCC: flat(100) },
      prices: { AAA: 105, BBB: 105, CCC: 104 },
      cash: 40,
    });
    const spent = actions.reduce((sum, a) => sum + (a.type === "buy" ? a.notional : 0), 0);
    expect(spent).toBeLessThanOrEqual(40);
    expect(actions).toHaveLength(1);
  });
});

describe("floorCents", () => {
  it("rounds down to whole cents", () => {
    expect(floorCents(2.999)).toBe(2.99);
    expect(floorCents(2)).toBe(2);
  });
});
