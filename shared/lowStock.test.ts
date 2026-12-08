/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  LOW_STOCK_SQL,
  OUT_OF_STOCK_SQL,
  REORDER_NOT_SET_SQL,
  STOCK_BUCKETS_SQL,
  stockLevelState,
  type LowStockRow,
} from "./lowStock";

const folders: string[] = [];
const TODAY = "2026-12-05";

function database(): DatabaseSync {
  const folder = mkdtempSync(join(tmpdir(), "medistore-lowstock-"));
  folders.push(folder);
  const db = new DatabaseSync(join(folder, "lowstock.db"));
  db.exec(`
    CREATE TABLE products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      pack_size INTEGER NOT NULL,
      unit_label TEXT NOT NULL,
      reorder_level_base INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE batches (
      id INTEGER PRIMARY KEY,
      product_id INTEGER NOT NULL,
      expiry TEXT NOT NULL,
      qty_on_hand_base INTEGER NOT NULL
    );

    INSERT INTO products (id, name, pack_size, unit_label, reorder_level_base) VALUES
      (1, 'Cefaclass 200mg', 10, 'tablet', 0),
      (2, 'meow', 1, 'packet', 0),
      (3, 'Amoxicillin 500mg', 10, 'capsule', 20),
      (4, 'Cetirizine 10mg', 10, 'tablet', 20),
      (5, 'Pantoprazole 40mg', 1, 'injection', 24),
      (6, 'New medicine', 10, 'tablet', 10);

    INSERT INTO batches (id, product_id, expiry, qty_on_hand_base) VALUES
      (1, 1, '2027-06-30', 30),
      (2, 2, '2027-01-31', 4),
      (3, 3, '2027-03-31', 12),
      (4, 3, '2026-01-31', 100),
      (5, 4, '2027-03-31', 60),
      (6, 5, '2027-06-30', 0);
  `);
  return db;
}

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe("low stock classification", () => {
  it("reports nothing sellable as out of stock, even without a reorder level", () => {
    expect(stockLevelState(0, 0)).toBe("out");
    expect(stockLevelState(0, 24)).toBe("out");
    expect(stockLevelState(30, 0)).toBe("not_set");
    expect(stockLevelState(4, 0)).toBe("not_set");
    expect(stockLevelState(20, 20)).toBe("below");
    expect(stockLevelState(19, 20)).toBe("below");
    expect(stockLevelState(21, 20)).toBe("ok");
    expect(stockLevelState(12, 20)).toBe("below");
  });

  it("lists stocked products at or below their level and ignores expired batches", () => {
    const db = database();
    const rows = db
      .prepare(LOW_STOCK_SQL)
      .all(TODAY) as unknown as LowStockRow[];
    expect(rows.map((row) => row.name)).toEqual(["Amoxicillin 500mg"]);
    // 112 units on hand, but 100 of them expired, so only 12 are sellable.
    expect(rows[0].sellable_base).toBe(12);
    expect(rows[0].reorder_level_base).toBe(20);
    db.close();
  });

  it("lists out-of-stock products instead of leaving them as not set", () => {
    const db = database();
    const rows = db
      .prepare(OUT_OF_STOCK_SQL)
      .all(TODAY) as unknown as LowStockRow[];
    expect(rows.map((row) => row.name)).toEqual(["Pantoprazole 40mg"]);
    expect(rows[0].sellable_base).toBe(0);
    expect(rows[0].reorder_level_base).toBe(24);
    db.close();
  });

  it("lists stocked products with no reorder level instead of hiding them", () => {
    const db = database();
    const rows = db
      .prepare(REORDER_NOT_SET_SQL)
      .all(TODAY) as unknown as LowStockRow[];
    expect(rows.map((row) => row.name)).toEqual(["meow", "Cefaclass 200mg"]);
    expect(rows.map((row) => row.sellable_base)).toEqual([4, 30]);
    expect(rows.every((row) => row.reorder_level_base === 0)).toBe(true);
    db.close();
  });

  it("keeps never-stocked products out of every list", () => {
    const db = database();
    const names = (sql: string) =>
      (
        db.prepare(sql).all(TODAY) as unknown as LowStockRow[]
      ).map((row) => row.name);
    expect(names(LOW_STOCK_SQL)).not.toContain("New medicine");
    expect(names(OUT_OF_STOCK_SQL)).not.toContain("New medicine");
    expect(names(REORDER_NOT_SET_SQL)).not.toContain("New medicine");
    db.close();
  });

  it("counts the three buckets the same way the lists show them", () => {
    const db = database();
    const buckets = db.prepare(STOCK_BUCKETS_SQL).get(TODAY) as unknown as {
      out_count: number;
      below_count: number;
      not_set_count: number;
    };
    expect(buckets.out_count).toBe(1);
    expect(buckets.below_count).toBe(1);
    expect(buckets.not_set_count).toBe(2);
    expect(
      buckets.out_count + buckets.below_count + buckets.not_set_count
    ).toBe(4);
    db.close();
  });
});
