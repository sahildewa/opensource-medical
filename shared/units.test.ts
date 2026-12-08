import { describe, expect, it } from "vitest";
import {
  baseToLoose,
  baseToPacks,
  formatQty,
  packAndLooseToBase,
  packsToBase,
} from "./units";

describe("units", () => {
  it("converts packs to base units", () => {
    expect(packsToBase(2, 10)).toBe(20);
    expect(packsToBase(0, 10)).toBe(0);
  });

  it("splits base units into whole packs and loose units", () => {
    expect(baseToPacks(23, 10)).toBe(2);
    expect(baseToLoose(23, 10)).toBe(3);
    expect(baseToPacks(10, 10)).toBe(1);
    expect(baseToLoose(10, 10)).toBe(0);
  });

  it("combines packs and loose units", () => {
    expect(packAndLooseToBase(2, 3, 10)).toBe(23);
    expect(packAndLooseToBase(0, 3, 10)).toBe(3);
    expect(packAndLooseToBase(1, 0, 10)).toBe(10);
  });

  it("rejects loose units that would fill a whole pack", () => {
    expect(() => packAndLooseToBase(0, 10, 10)).toThrow();
  });

  it("formats quantities for humans", () => {
    expect(formatQty(23, 10, "tablet")).toBe("2 packs + 3 tablets");
    expect(formatQty(11, 10, "tablet")).toBe("1 pack + 1 tablet");
    expect(formatQty(10, 10, "tablet")).toBe("1 pack");
    expect(formatQty(10, 1, "ml")).toBe("10 ml");
    expect(formatQty(0, 10, "tablet")).toBe("0 tablets");
  });

  it("rejects invalid pack sizes", () => {
    expect(() => packsToBase(1, 0)).toThrow();
    expect(() => baseToPacks(-1, 10)).toThrow();
  });
});
