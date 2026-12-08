import { describe, expect, it } from "vitest";
import {
  gtinCheckDigit,
  isValidGtin,
  looksLikeGs1,
  parseGs1,
} from "./gs1";

const FNC1 = "\u001d";
const GTIN = "00012345600012";

describe("GTIN", () => {
  it("computes the check digit", () => {
    expect(gtinCheckDigit("0001234560001")).toBe(2);
  });

  it("validates known GTINs", () => {
    expect(isValidGtin(GTIN)).toBe(true);
    expect(isValidGtin("00012345600013")).toBe(false);
    expect(isValidGtin("12345")).toBe(false);
  });
});

describe("GS1 element strings", () => {
  it("parses GTIN, expiry, batch and quantity", () => {
    const raw = `01${GTIN}1727083110BATCH123${FNC1}3010`;
    const parsed = parseGs1(raw);
    expect(parsed.gtin).toBe(GTIN);
    expect(parsed.expiry).toBe("2027-08-31");
    expect(parsed.batchNo).toBe("BATCH123");
    expect(parsed.qty).toBe(10);
  });

  it("parses the human-readable parenthesised form", () => {
    const parsed = parseGs1(`(01)${GTIN}(17)270831(10)LOT-9(30)2`);
    expect(parsed.gtin).toBe(GTIN);
    expect(parsed.expiry).toBe("2027-08-31");
    expect(parsed.batchNo).toBe("LOT-9");
    expect(parsed.qty).toBe(2);
  });

  it("strips a symbology identifier", () => {
    const parsed = parseGs1(`]d201${GTIN}17270831`);
    expect(parsed.gtin).toBe(GTIN);
    expect(parsed.expiry).toBe("2027-08-31");
  });

  it("uses best-before when expiry is absent", () => {
    const parsed = parseGs1(`01${GTIN}15270131`);
    expect(parsed.expiry).toBe("2027-01-31");
  });

  it("does not treat a plain retail barcode as GS1", () => {
    expect(looksLikeGs1("8901234567890")).toBe(false);
    expect(looksLikeGs1(`01${GTIN}17270831`)).toBe(true);
  });

  it("rejects malformed GS1 data", () => {
    expect(() => parseGs1("01123")).toThrow();
    expect(() => parseGs1("hello")).toThrow();
  });
});
