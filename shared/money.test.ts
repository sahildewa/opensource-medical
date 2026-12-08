import { describe, expect, it } from "vitest";
import {
  formatPaise,
  lineGrossPaise,
  paiseFromRupees,
  splitInclusiveTax,
  sumPaise,
} from "./money";

describe("money", () => {
  it("converts rupees to integer paise without float drift", () => {
    expect(paiseFromRupees(12.35)).toBe(1235);
    expect(paiseFromRupees(0.1 + 0.2)).toBe(30);
    expect(paiseFromRupees(0)).toBe(0);
  });

  it("rejects non-finite rupee input", () => {
    expect(() => paiseFromRupees(Number.NaN)).toThrow();
  });

  it("formats paise as Indian rupees", () => {
    expect(formatPaise(123456)).toBe("₹1,234.56");
    expect(formatPaise(5)).toBe("₹0.05");
    expect(formatPaise(-1050)).toBe("-₹10.50");
    expect(formatPaise(100000000)).toBe("₹1,000,000.00");
  });

  it("splits 12% GST out of an MRP-inclusive amount", () => {
    const split = splitInclusiveTax(12000, 1200);
    expect(split.taxablePaise).toBe(10714);
    expect(split.taxPaise).toBe(1286);
    expect(split.taxablePaise + split.taxPaise).toBe(12000);
  });

  it("keeps all money for a zero-rate line", () => {
    const split = splitInclusiveTax(999, 0);
    expect(split).toEqual({
      taxablePaise: 999,
      taxPaise: 0,
      grossPaise: 999,
      rateBps: 0,
    });
  });

  it("always reconstitutes the gross after rounding", () => {
    for (const gross of [1, 7, 99, 1000, 12345, 99999]) {
      for (const rate of [0, 500, 1200, 1800]) {
        const split = splitInclusiveTax(gross, rate);
        expect(split.taxablePaise + split.taxPaise).toBe(gross);
      }
    }
  });

  it("prices a loose line from the pack MRP", () => {
    expect(lineGrossPaise(10050, 3, 10)).toBe(3015);
    expect(lineGrossPaise(10050, 10, 10)).toBe(10050);
  });

  it("sums paise", () => {
    expect(sumPaise([100, 250, 499])).toBe(849);
    expect(sumPaise([])).toBe(0);
  });
});
