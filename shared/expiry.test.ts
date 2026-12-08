import { describe, expect, it } from "vitest";
import {
  daysUntil,
  expiryStatus,
  isExpired,
  isSellable,
  lastDayOfMonth,
  parseExpiry,
  todayIso,
} from "./expiry";

describe("expiry parsing", () => {
  it("turns a month into the last day of that month", () => {
    expect(parseExpiry("2027-08")).toBe("2027-08-31");
    expect(parseExpiry("2027-02")).toBe("2027-02-28");
    expect(parseExpiry("2028-02")).toBe("2028-02-29");
    expect(parseExpiry("2027-04")).toBe("2027-04-30");
  });

  it("keeps a full ISO date", () => {
    expect(parseExpiry("2027-08-15")).toBe("2027-08-15");
    expect(parseExpiry(" 2027-08-15 ")).toBe("2027-08-15");
  });

  it("accepts human month/year formats", () => {
    expect(parseExpiry("08/2027")).toBe("2027-08-31");
    expect(parseExpiry("8/2027")).toBe("2027-08-31");
    expect(parseExpiry("08-2027")).toBe("2027-08-31");
  });

  it("accepts GS1 YYMMDD", () => {
    expect(parseExpiry("270831")).toBe("2027-08-31");
  });

  it("rejects impossible and unrecognised dates", () => {
    expect(() => parseExpiry("2027-13")).toThrow();
    expect(() => parseExpiry("2027-02-30")).toThrow();
    expect(() => parseExpiry("not-a-date")).toThrow();
    expect(() => parseExpiry("")).toThrow();
  });

  it("computes month lengths", () => {
    expect(lastDayOfMonth(2028, 2)).toBe(29);
    expect(lastDayOfMonth(2027, 12)).toBe(31);
  });
});

describe("expiry status", () => {
  const today = "2026-11-26";

  it("is sellable through the last day of expiry", () => {
    expect(isExpired("2026-11-26", today)).toBe(false);
    expect(isSellable("2026-11-26", today)).toBe(true);
    expect(isExpired("2026-11-25", today)).toBe(true);
  });

  it("counts days to expiry", () => {
    expect(daysUntil("2026-11-26", today)).toBe(0);
    expect(daysUntil("2026-12-26", today)).toBe(30);
    expect(daysUntil("2026-11-25", today)).toBe(-1);
  });

  it("classifies expired, critical, warning and ok", () => {
    expect(expiryStatus("2026-11-25", today)).toBe("expired");
    expect(expiryStatus("2026-12-26", today)).toBe("critical");
    expect(expiryStatus("2026-12-27", today)).toBe("warning");
    expect(expiryStatus("2027-02-24", today)).toBe("warning");
    expect(expiryStatus("2027-02-25", today)).toBe("ok");
  });

  it("produces an ISO today", () => {
    expect(todayIso(new Date("2026-11-26T10:30:00Z"))).toBe("2026-11-26");
  });
});
