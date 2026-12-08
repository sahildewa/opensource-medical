/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  canSeeSales,
  lastSevenDays,
  monthToDate,
  periodBinds,
  periodTotals,
  SALES_PERIOD_SQL,
  salesForRole,
  type PeriodTotalsRow,
} from "./dashboard";

const folders: string[] = [];
const TODAY = "2026-12-05";

function database(): DatabaseSync {
  const folder = mkdtempSync(join(tmpdir(), "medistore-dashboard-"));
  folders.push(folder);
  const db = new DatabaseSync(join(folder, "dashboard.db"));
  db.exec(`
    CREATE TABLE sales (
      id INTEGER PRIMARY KEY,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      total_paise INTEGER NOT NULL,
      tax_paise INTEGER NOT NULL
    );
    CREATE TABLE sales_daily_totals (
      day TEXT PRIMARY KEY,
      bills INTEGER NOT NULL,
      total_paise INTEGER NOT NULL,
      tax_paise INTEGER NOT NULL
    );

    INSERT INTO sales (id, created_at, status, total_paise, tax_paise) VALUES
      (1, '2026-12-05T10:15:00.000Z', 'completed', 12000, 1830),
      (2, '2026-12-02T09:00:00.000Z', 'completed', 5000, 763),
      (3, '2026-11-30T18:00:00.000Z', 'completed', 3000, 458),
      (4, '2026-11-20T12:00:00.000Z', 'completed', 8000, 1220),
      (5, '2026-12-05T11:00:00.000Z', 'cancelled', 9000, 1373),
      (6, '2026-12-01T08:30:00.000Z', 'completed', 2000, 305);

    INSERT INTO sales_daily_totals (day, bills, total_paise, tax_paise) VALUES
      ('2026-12-03', 2, 7000, 1067),
      ('2026-11-30', 1, 2500, 381),
      ('2026-11-25', 3, 4000, 610);
  `);
  return db;
}

function totals(db: DatabaseSync, range: { from: string; to: string }) {
  const row = db
    .prepare(SALES_PERIOD_SQL)
    .get(...periodBinds(range)) as unknown as PeriodTotalsRow;
  return periodTotals(row);
}

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe("dashboard ranges", () => {
  it("counts the last 7 days including today", () => {
    expect(lastSevenDays(TODAY)).toEqual({ from: "2026-11-29", to: "2026-12-05" });
  });

  it("walks across a month and a year boundary", () => {
    expect(lastSevenDays("2026-01-03")).toEqual({
      from: "2025-12-28",
      to: "2026-01-03",
    });
    expect(lastSevenDays("2026-03-01")).toEqual({
      from: "2026-02-23",
      to: "2026-03-01",
    });
  });

  it("starts the month on the first day", () => {
    expect(monthToDate(TODAY)).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    expect(monthToDate("2026-02-01")).toEqual({
      from: "2026-02-01",
      to: "2026-02-01",
    });
  });

  it("rejects a date that is not a real calendar day", () => {
    expect(() => lastSevenDays("2026-02-30")).toThrow(/Invalid date/);
    expect(() => monthToDate("")).toThrow(/Invalid date/);
  });
});

describe("who sees the sales money", () => {
  it("only lets the admin see the sales totals", () => {
    expect(canSeeSales("admin")).toBe(true);
    expect(canSeeSales("pharmacist")).toBe(false);
    expect(canSeeSales("cashier")).toBe(false);
  });

  it("strips the sales totals from the dashboard payload for a cashier", () => {
    const payload = {
      date: "2026-12-05",
      bills: 2,
      totalPaise: 12000,
      taxPaise: 1830,
      salesWeek: { bills: 7, totalPaise: 31500, taxPaise: 4804 },
      salesMonth: { bills: 5, totalPaise: 26000, taxPaise: 3965 },
      onlineBills: 1,
      lowStockCount: 3,
    };

    const admin = salesForRole(payload, "admin");
    expect(admin.totalPaise).toBe(12000);
    expect(admin.salesWeek).toEqual(payload.salesWeek);

    const cashier = salesForRole(payload, "cashier");
    expect(cashier).not.toHaveProperty("totalPaise");
    expect(cashier).not.toHaveProperty("bills");
    expect(cashier).not.toHaveProperty("taxPaise");
    expect(cashier).not.toHaveProperty("salesWeek");
    expect(cashier).not.toHaveProperty("salesMonth");
    // Stock figures stay, and the payload still carries its date.
    expect(cashier.lowStockCount).toBe(3);
    expect(cashier.date).toBe("2026-12-05");
  });
});

describe("sales period totals", () => {
  it("adds live completed bills to the archived daily totals for the week", () => {
    const db = database();
    // Live: 2026-12-05, 12-02, 11-30, 12-01. Archived: 12-03 and 11-30.
    expect(totals(db, lastSevenDays(TODAY))).toEqual({
      bills: 7,
      totalPaise: 31500,
      taxPaise: 4804,
    });
    db.close();
  });

  it("counts the month to date and leaves last month out", () => {
    const db = database();
    // Live: 12-05, 12-02, 12-01. Archived: 12-03. 11-30 and 11-25 are out.
    expect(totals(db, monthToDate(TODAY))).toEqual({
      bills: 5,
      totalPaise: 26000,
      taxPaise: 3965,
    });
    db.close();
  });

  it("excludes a cancelled bill instead of counting it twice", () => {
    const db = database();
    const range = lastSevenDays(TODAY);
    const before = totals(db, range);
    db.exec("UPDATE sales SET status = 'cancelled' WHERE id = 1");
    const after = totals(db, range);
    // The cancelled bill leaves the summed money and is not archived anywhere.
    expect(after.totalPaise).toBe(before.totalPaise - 12000);
    expect(after.taxPaise).toBe(before.taxPaise - 1830);
    expect(after.bills).toBe(before.bills - 1);
    db.close();
  });
});
