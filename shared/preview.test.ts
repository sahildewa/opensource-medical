import { describe, expect, it } from "vitest";
import { PREVIEW_LIMIT, previewed, showsSeeAll } from "./preview";

const rows = [1, 2, 3, 4, 5, 6];

describe("card preview", () => {
  it("shows the first four rows by default", () => {
    expect(previewed(rows, false)).toEqual([1, 2, 3, 4]);
    expect(PREVIEW_LIMIT).toBe(4);
  });

  it("shows every row once expanded", () => {
    expect(previewed(rows, true)).toEqual(rows);
  });

  it("shows all rows when there are four or fewer", () => {
    expect(previewed([1, 2], false)).toEqual([1, 2]);
    expect(previewed([1, 2], true)).toEqual([1, 2]);
  });

  it("offers See all only when there are more than four rows", () => {
    expect(showsSeeAll(0)).toBe(false);
    expect(showsSeeAll(4)).toBe(false);
    expect(showsSeeAll(5)).toBe(true);
    expect(showsSeeAll(9)).toBe(true);
  });
});
