import { describe, expect, it } from "vitest";
import {
  earliestArchiveDate,
  parseDateOnly,
  PROTECTED_TABLES,
  PURGE_TABLES,
  RETENTION_YEARS,
  safeCutoff,
  subtractYears,
  validateArchiveRequest,
} from "./retention";

const TODAY = "2026-11-26";

describe("retention windows", () => {
  it("keeps the legal minimums: 3 years for the H1 register, 2 for finance", () => {
    expect(RETENTION_YEARS.scheduleRegister).toBe(3);
    expect(RETENTION_YEARS.financial).toBe(2);
    expect(earliestArchiveDate(TODAY)).toBe("2023-11-26");
  });

  it("allows a purge date older than the 3 year window", () => {
    expect(validateArchiveRequest("2023-11-25", TODAY)).toEqual({ allowed: true });
    expect(validateArchiveRequest("2019-01-01", TODAY)).toEqual({ allowed: true });
  });

  it("blocks a date inside the 3 year schedule register window, even though it is past 2 years", () => {
    const result = validateArchiveRequest("2024-06-01", TODAY);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toContain("legal retention");
      expect(result.reason).toContain("3 years");
      expect(result.reason).toContain("2023-11-26");
    }
  });

  it("blocks a date inside the 2 year financial window", () => {
    const result = validateArchiveRequest("2025-12-31", TODAY);
    expect(result.allowed).toBe(false);
  });

  it("blocks today, future dates and malformed dates", () => {
    expect(validateArchiveRequest(TODAY, TODAY).allowed).toBe(false);
    expect(validateArchiveRequest("2027-01-01", TODAY).allowed).toBe(false);
    expect(validateArchiveRequest("2026-02-30", TODAY).allowed).toBe(false);
    expect(validateArchiveRequest("26-11-2023", TODAY).allowed).toBe(false);
    expect(validateArchiveRequest("", TODAY).allowed).toBe(false);
  });

  it("never returns a per-table cutoff inside that table's window", () => {
    const requested = "2025-01-01";
    for (const years of [2, 3]) {
      const cutoff = safeCutoff(requested, TODAY, years);
      expect(cutoff <= subtractYears(TODAY, years)).toBe(true);
    }
    // An old requested date is kept as-is.
    expect(safeCutoff("2015-05-05", TODAY, 3)).toBe("2015-05-05");
  });

  it("clamps 29 February when subtracting years", () => {
    expect(subtractYears("2028-02-29", 3)).toBe("2025-02-28");
    expect(subtractYears("2024-02-29", 1)).toBe("2023-02-28");
    expect(parseDateOnly("2028-02-29")).not.toBeNull();
  });
});

describe("purge table safety list", () => {
  it("only ever targets transactional rows and logs", () => {
    const allowed = new Set<string>(PURGE_TABLES);
    for (const table of ["products", "batches", "suppliers", "customers", "stock_movements"]) {
      expect(allowed.has(table)).toBe(false);
    }
    expect(PROTECTED_TABLES).not.toContain("sales");
    expect(PURGE_TABLES).toContain("schedule_register_entries");
    expect(PURGE_TABLES).toContain("audit_log");
    expect(PURGE_TABLES).toContain("login_events");
  });

  it("keeps every protected table out of the purge list", () => {
    const allowed = new Set<string>(PURGE_TABLES);
    for (const table of PROTECTED_TABLES) {
      expect(allowed.has(table)).toBe(false);
    }
  });
});
