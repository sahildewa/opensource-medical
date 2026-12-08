/**
 * Low stock rules shared by the API, the cron job and the tests.
 *
 * `reorder_level_base` is stored in base units, exactly like
 * `qty_on_hand_base`, so the two are compared directly with no pack
 * conversion. Only batches that are still sellable (not expired) count.
 *
 * A product whose reorder level is 0 has no threshold at all, so it is counted
 * separately as "reorder level not set". Out of stock wins over "not set": a
 * product with nothing sellable is reported as out of stock, not as a product
 * that merely lacks a level.
 */

export type LowStockRow = {
  id: number;
  name: string;
  pack_size: number;
  unit_label: string;
  reorder_level_base: number;
  sellable_base: number;
};

export type StockLevelState = "out" | "below" | "not_set" | "ok";

export function stockLevelState(
  sellableBase: number,
  reorderLevelBase: number
): StockLevelState {
  if (!Number.isFinite(sellableBase) || sellableBase <= 0) return "out";
  if (!Number.isInteger(reorderLevelBase) || reorderLevelBase <= 0) return "not_set";
  return sellableBase <= reorderLevelBase ? "below" : "ok";
}

const SELLABLE_COLUMN = `COALESCE(SUM(CASE WHEN b.expiry >= ? THEN b.qty_on_hand_base ELSE 0 END), 0)
           AS sellable_base`;

/**
 * Products that still have stock but are at or below their reorder level.
 * Out-of-stock products are reported by `OUT_OF_STOCK_SQL` instead, so the
 * three lists stay mutually exclusive. One bind: today (ISO date).
 */
export const LOW_STOCK_SQL = `
  SELECT p.id, p.name, p.pack_size, p.unit_label, p.reorder_level_base,
         ${SELLABLE_COLUMN}
  FROM products p LEFT JOIN batches b ON b.product_id = p.id
  WHERE p.is_active = 1 AND p.reorder_level_base > 0
  GROUP BY p.id
  HAVING sellable_base > 0 AND sellable_base <= p.reorder_level_base
  ORDER BY sellable_base ASC, p.name COLLATE NOCASE
`;

/**
 * Products with nothing sellable left, whatever their reorder level is. The
 * inner join on batches keeps never-stocked products out of the list, so a
 * freshly created medicine does not appear until it is received. One bind:
 * today (ISO date).
 */
export const OUT_OF_STOCK_SQL = `
  SELECT p.id, p.name, p.pack_size, p.unit_label, p.reorder_level_base,
         ${SELLABLE_COLUMN}
  FROM products p JOIN batches b ON b.product_id = p.id
  WHERE p.is_active = 1
  GROUP BY p.id
  HAVING sellable_base <= 0
  ORDER BY p.reorder_level_base DESC, p.name COLLATE NOCASE
`;

/**
 * Products that have been stocked at least once, still have stock, and have no
 * reorder level. Out-of-stock products belong to `OUT_OF_STOCK_SQL`, so they
 * are excluded here. The inner join on batches keeps never-stocked products
 * out of the list. One bind: today (ISO date).
 */
export const REORDER_NOT_SET_SQL = `
  SELECT p.id, p.name, p.pack_size, p.unit_label, p.reorder_level_base,
         ${SELLABLE_COLUMN}
  FROM products p JOIN batches b ON b.product_id = p.id
  WHERE p.is_active = 1 AND p.reorder_level_base = 0
  GROUP BY p.id
  HAVING sellable_base > 0
  ORDER BY sellable_base ASC, p.name COLLATE NOCASE
`;

/**
 * Counts for all three buckets in one round trip, using the same rules as the
 * lists above. One bind: today (ISO date).
 */
export const STOCK_BUCKETS_SQL = `
  SELECT
    COALESCE(SUM(CASE WHEN sellable_base <= 0 THEN 1 ELSE 0 END), 0) AS out_count,
    COALESCE(SUM(CASE
      WHEN sellable_base > 0 AND sellable_base <= reorder_level_base THEN 1 ELSE 0 END), 0)
      AS below_count,
    COALESCE(SUM(CASE
      WHEN sellable_base > 0 AND reorder_level_base <= 0 THEN 1 ELSE 0 END), 0)
      AS not_set_count
  FROM (
    SELECT p.id, p.reorder_level_base,
           COALESCE(SUM(CASE WHEN b.expiry >= ? THEN b.qty_on_hand_base ELSE 0 END), 0)
             AS sellable_base
    FROM products p JOIN batches b ON b.product_id = p.id
    WHERE p.is_active = 1
    GROUP BY p.id
  )
`;
