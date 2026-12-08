import { describe, expect, it } from "vitest";
import { allocateFefo, availableBase, type StockLot } from "./fefo";

const today = "2026-11-26";

const lots: StockLot[] = [
  { batchId: 10, expiry: "2027-03-31", qtyOnHandBase: 10 },
  { batchId: 11, expiry: "2027-01-31", qtyOnHandBase: 5 },
  { batchId: 12, expiry: "2026-01-31", qtyOnHandBase: 50 },
];

describe("FEFO", () => {
  it("takes the earliest expiry first and splits across batches", () => {
    const result = allocateFefo(lots, 8, today);
    expect(result.allocations).toEqual([
      { batchId: 11, expiry: "2027-01-31", qtyBase: 5 },
      { batchId: 10, expiry: "2027-03-31", qtyBase: 3 },
    ]);
    expect(result.allocatedBase).toBe(8);
    expect(result.shortfallBase).toBe(0);
  });

  it("never allocates expired stock", () => {
    const result = allocateFefo(lots, 15, today);
    expect(result.allocations.map((a) => a.batchId)).toEqual([11, 10]);
    expect(result.shortfallBase).toBe(0);
  });

  it("reports shortfall instead of overselling", () => {
    const result = allocateFefo(lots, 20, today);
    expect(result.allocatedBase).toBe(15);
    expect(result.shortfallBase).toBe(5);
  });

  it("treats a batch expiring today as usable", () => {
    const result = allocateFefo(
      [{ batchId: 1, expiry: today, qtyOnHandBase: 2 }],
      2,
      today
    );
    expect(result.allocations).toEqual([
      { batchId: 1, expiry: today, qtyBase: 2 },
    ]);
  });

  it("breaks expiry ties by batch id for determinism", () => {
    const result = allocateFefo(
      [
        { batchId: 9, expiry: "2027-01-31", qtyOnHandBase: 1 },
        { batchId: 3, expiry: "2027-01-31", qtyOnHandBase: 1 },
      ],
      2,
      today
    );
    expect(result.allocations.map((a) => a.batchId)).toEqual([3, 9]);
  });

  it("rejects zero or negative quantity", () => {
    expect(() => allocateFefo(lots, 0, today)).toThrow();
    expect(() => allocateFefo(lots, -1, today)).toThrow();
  });

  it("counts only sellable stock as available", () => {
    expect(availableBase(lots, today)).toBe(15);
  });
});
