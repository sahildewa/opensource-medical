/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { DECREMENT_BATCH_SQL } from "./stock";

const folders: string[] = [];

function database(): DatabaseSync {
  const folder = mkdtempSync(join(tmpdir(), "medistore-stock-"));
  folders.push(folder);
  const db = new DatabaseSync(join(folder, "stock.db"));
  db.exec(`
    CREATE TABLE batches (
      id INTEGER PRIMARY KEY,
      qty_on_hand_base INTEGER NOT NULL,
      expiry TEXT NOT NULL
    );
  `);
  return db;
}

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe("last unit concurrency", () => {
  it("lets only one of a sale and a supplier return take the last unit", () => {
    const db = database();
    const second = new DatabaseSync(join(folders[folders.length - 1], "stock.db"));
    db.exec("INSERT INTO batches (id, qty_on_hand_base, expiry) VALUES (1, 1, '2099-12-31')");

    // Both requests run the same guarded decrement. D1/SQLite serialises the
    // writes; the WHERE clause means only one of them changes a row.
    const sale = db.prepare(DECREMENT_BATCH_SQL).run(1, 1, 1);
    const supplierReturn = second.prepare(DECREMENT_BATCH_SQL).run(1, 1, 1);

    expect(Number(sale.changes) + Number(supplierReturn.changes)).toBe(1);
    const row = db.prepare("SELECT qty_on_hand_base FROM batches WHERE id = 1").get() as {
      qty_on_hand_base: number;
    };
    expect(row.qty_on_hand_base).toBe(0);
    second.close();
    db.close();
  });
});

describe("supplier return stock movement", () => {
  it("reduces the same batch and refuses more than is on hand", () => {
    const db = database();
    db.exec(`
      CREATE TABLE supplier_returns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_no TEXT NOT NULL,
        batch_id INTEGER NOT NULL,
        qty_base INTEGER NOT NULL,
        reason TEXT NOT NULL
      );
      INSERT INTO batches (id, qty_on_hand_base, expiry) VALUES (7, 5, '2099-12-31');
    `);
    const insertReturn = db.prepare(
      `INSERT INTO supplier_returns (note_no, batch_id, qty_base, reason)
       SELECT ?, id, ?, ? FROM batches WHERE id = ? AND qty_on_hand_base >= ?`
    );
    const decrement = db.prepare(DECREMENT_BATCH_SQL);

    const created = insertReturn.run("DN-1", 4, "Damaged", 7, 4);
    expect(Number(created.changes)).toBe(1);
    expect(Number(decrement.run(4, 7, 4).changes)).toBe(1);

    const tooMany = insertReturn.run("DN-2", 3, "Damaged", 7, 3);
    expect(Number(tooMany.changes)).toBe(0);
    expect(Number(decrement.run(3, 7, 3).changes)).toBe(0);

    const row = db.prepare("SELECT qty_on_hand_base FROM batches WHERE id = 7").get() as {
      qty_on_hand_base: number;
    };
    expect(row.qty_on_hand_base).toBe(1);
    const notes = db.prepare("SELECT COUNT(*) AS count FROM supplier_returns").get() as {
      count: number;
    };
    expect(notes.count).toBe(1);
    db.close();
  });
});
