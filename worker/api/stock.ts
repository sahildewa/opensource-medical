import { Hono } from "hono";
import { guard } from "../auth";
import { looksLikeGs1, parseGs1, type Gs1Data } from "../../shared/gs1";
import {
  LOW_STOCK_SQL,
  OUT_OF_STOCK_SQL,
  REORDER_NOT_SET_SQL,
  STOCK_BUCKETS_SQL,
} from "../../shared/lowStock";
import {
  lastSevenDays,
  monthToDate,
  periodBinds,
  periodTotals,
  salesForRole,
  SALES_PERIOD_SQL,
  type SalesRange,
} from "../../shared/dashboard";
import type { AppEnv } from "../env";
import { bad, todayInShop } from "./helpers";

export const stockRoutes = new Hono<AppEnv>();

stockRoutes.get("/stock", guard("stock"), async (c) => {
  const today = todayInShop();
  const filter = c.req.query("filter") ?? "all";
  const where =
    filter === "expired"
      ? "AND b.expiry < ?"
      : filter === "near"
        ? "AND b.expiry >= ? AND b.expiry <= date(?, '+90 day')"
        : filter === "sellable"
          ? "AND b.expiry >= ?"
          : "";
  // Match the placeholders in `where` exactly: near has 2, expired/sellable
  // have 1, and the unfiltered query has none.
  const binds =
    filter === "near"
      ? [today, today]
      : filter === "expired" || filter === "sellable"
        ? [today]
        : [];

  const result = await c.env.DB.prepare(
    `SELECT b.id AS batch_id, b.batch_no, b.expiry, b.qty_on_hand_base,
            b.mrp_paise_per_pack, b.purchase_rate_paise_per_pack, b.supplier_id,
            p.id AS product_id, p.name, p.pack_size, p.unit_label, p.schedule,
            p.reorder_level_base, COALESCE(t.rate_bps, 0) AS rate_bps,
            s.name AS supplier_name
     FROM batches b
     JOIN products p ON p.id = b.product_id
     LEFT JOIN tax_rates t ON t.id = p.tax_rate_id
     LEFT JOIN suppliers s ON s.id = b.supplier_id
     WHERE b.qty_on_hand_base > 0 ${where}
     ORDER BY p.name COLLATE NOCASE, b.expiry ASC, b.id ASC`
  )
    .bind(...binds)
    .all();

  return c.json({ today, batches: result.results });
});

stockRoutes.get("/stock/low", guard("stock"), async (c) => {
  const today = todayInShop();
  const [low, notSet, out] = await Promise.all([
    c.env.DB.prepare(LOW_STOCK_SQL).bind(today).all(),
    c.env.DB.prepare(REORDER_NOT_SET_SQL).bind(today).all(),
    c.env.DB.prepare(OUT_OF_STOCK_SQL).bind(today).all(),
  ]);
  return c.json({
    today,
    products: low.results,
    reorderNotSet: notSet.results,
    outOfStock: out.results,
  });
});

function gtinVariants(code: string): string[] {
  const variants = new Set<string>([code]);
  if (/^\d{14}$/.test(code)) {
    variants.add(code.replace(/^0+/, ""));
    variants.add(code.slice(1));
  }
  if (/^\d{13}$/.test(code)) {
    variants.add(`0${code}`);
  }
  if (/^\d{12}$/.test(code)) {
    variants.add(`0${code}`);
    variants.add(`00${code}`);
  }
  return [...variants];
}

stockRoutes.get("/barcode/:code", async (c) => {
  const raw = decodeURIComponent(c.req.param("code") ?? "").trim();
  if (!raw) bad("Barcode is required");

  let gs1: Gs1Data | null = null;
  if (looksLikeGs1(raw)) {
    try {
      gs1 = parseGs1(raw);
    } catch {
      gs1 = null;
    }
  }

  const codes = new Set<string>();
  for (const value of [raw, ...(gs1?.gtin ? gtinVariants(gs1.gtin) : [])]) {
    for (const variant of gtinVariants(value)) codes.add(variant);
  }
  const list = [...codes];
  const placeholders = list.map(() => "?").join(",");

  const product = await c.env.DB.prepare(
    `SELECT p.*, COALESCE(t.rate_bps, 0) AS rate_bps,
            COALESCE((SELECT SUM(b.qty_on_hand_base) FROM batches b
                      WHERE b.product_id = p.id AND b.expiry >= ?), 0) AS sellable_base
     FROM product_barcodes bc
     JOIN products p ON p.id = bc.product_id
     LEFT JOIN tax_rates t ON t.id = p.tax_rate_id
     WHERE bc.barcode IN (${placeholders}) AND p.is_active = 1
     LIMIT 1`
  )
    .bind(todayInShop(), ...list)
    .first();

  if (!product) {
    return c.json({ error: "Unknown barcode", code: raw, gs1 }, 404);
  }
  return c.json({ product, barcode: raw, gs1 });
});

async function loadPeriodTotals(db: D1Database, range: SalesRange) {
  const row = await db
    .prepare(SALES_PERIOD_SQL)
    .bind(...periodBinds(range))
    .first<{
      bills: number | null;
      total_paise: number | null;
      tax_paise: number | null;
    }>();
  return periodTotals(row);
}

stockRoutes.get("/dashboard", async (c) => {
  const requested = c.req.query("date");
  const date =
    requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayInShop();
  const week = lastSevenDays(date);
  const month = monthToDate(date);

  const [
    day,
    buckets,
    expiryCounts,
    dues,
    recent,
    weekTotals,
    monthTotals,
  ] = await Promise.all([
    c.env.DB.prepare(
      // Live bills plus the totals archived when older bills were removed, so
      // history does not change after an archive run.
      `SELECT
         (SELECT COUNT(*) FROM sales
          WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
         + COALESCE((SELECT SUM(bills) FROM sales_daily_totals WHERE day = ?), 0) AS bills,
         (SELECT COALESCE(SUM(total_paise), 0) FROM sales
          WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
         + COALESCE((SELECT SUM(total_paise) FROM sales_daily_totals WHERE day = ?), 0) AS total_paise,
         (SELECT COALESCE(SUM(tax_paise), 0) FROM sales
          WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
         + COALESCE((SELECT SUM(tax_paise) FROM sales_daily_totals WHERE day = ?), 0) AS tax_paise,
         (SELECT COUNT(*) FROM sales
          WHERE status = 'completed' AND sale_type = 'online'
            AND substr(created_at, 1, 10) = ?) AS online_bills,
         (SELECT COUNT(*) FROM sales
          WHERE status = 'completed' AND sale_type = 'home_delivery'
            AND substr(created_at, 1, 10) = ?) AS home_delivery_bills`
    )
      .bind(date, date, date, date, date, date, date, date)
      .first<{
        bills: number;
        total_paise: number;
        tax_paise: number;
        online_bills: number;
        home_delivery_bills: number;
      }>(),
    c.env.DB.prepare(STOCK_BUCKETS_SQL).bind(date).first<{
      out_count: number | null;
      below_count: number | null;
      not_set_count: number | null;
    }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN expiry < ? THEN 1 ELSE 0 END) AS expired,
         SUM(CASE WHEN expiry >= ? AND expiry <= date(?, '+90 day') THEN 1 ELSE 0 END) AS near_expiry
       FROM batches WHERE qty_on_hand_base > 0`
    )
      .bind(date, date, date)
      .first<{ expired: number | null; near_expiry: number | null }>(),
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(s.total_paise -
         COALESCE((SELECT SUM(p.amount_paise) FROM payments p WHERE p.sale_id = s.id), 0)), 0) AS due_paise
       FROM sales s WHERE s.status = 'completed' AND s.payment_status IN ('credit', 'partial')`
    ).first<{ due_paise: number }>(),
    c.env.DB.prepare(
      `SELECT id, bill_no, total_paise, payment_status, created_at, patient_name, sale_type
       FROM sales ORDER BY id DESC LIMIT 8`
    ).all(),
    loadPeriodTotals(c.env.DB, week),
    loadPeriodTotals(c.env.DB, month),
  ]);

  // Sales totals are for the admin only; the client hides the cards, and this
  // keeps the numbers off the wire for pharmacists and cashiers.
  const role = c.get("user")?.role ?? "";
  return c.json(
    salesForRole(
      {
        date,
        bills: day?.bills ?? 0,
        totalPaise: day?.total_paise ?? 0,
        taxPaise: day?.tax_paise ?? 0,
        salesWeek: weekTotals,
        salesMonth: monthTotals,
        onlineBills: day?.online_bills ?? 0,
        homeDeliveryBills: day?.home_delivery_bills ?? 0,
        outOfStockCount: buckets?.out_count ?? 0,
        lowStockCount: buckets?.below_count ?? 0,
        reorderNotSetCount: buckets?.not_set_count ?? 0,
        stockAttentionCount:
          (buckets?.out_count ?? 0) +
          (buckets?.below_count ?? 0) +
          (buckets?.not_set_count ?? 0),
        expiredCount: expiryCounts?.expired ?? 0,
        nearExpiryCount: expiryCounts?.near_expiry ?? 0,
        creditDuePaise: dues?.due_paise ?? 0,
        recentSales: recent.results,
      },
      role
    )
  );
});

stockRoutes.get("/alerts", async (c) => {
  const today = todayInShop();
  const [low, notSet, out, near, expired] = await Promise.all([
    c.env.DB.prepare(`${LOW_STOCK_SQL} LIMIT 25`).bind(today).all(),
    c.env.DB.prepare(`${REORDER_NOT_SET_SQL} LIMIT 25`).bind(today).all(),
    c.env.DB.prepare(`${OUT_OF_STOCK_SQL} LIMIT 25`).bind(today).all(),
    c.env.DB.prepare(
      `SELECT b.id AS batch_id, b.batch_no, b.expiry, b.qty_on_hand_base,
              p.name, p.pack_size, p.unit_label
       FROM batches b JOIN products p ON p.id = b.product_id
       WHERE b.qty_on_hand_base > 0 AND b.expiry >= ?
         AND b.expiry <= date(?, '+90 day')
       ORDER BY b.expiry ASC, p.name COLLATE NOCASE LIMIT 40`
    )
      .bind(today, today)
      .all(),
    c.env.DB.prepare(
      `SELECT b.id AS batch_id, b.batch_no, b.expiry, b.qty_on_hand_base,
              p.name, p.pack_size, p.unit_label
       FROM batches b JOIN products p ON p.id = b.product_id
       WHERE b.qty_on_hand_base > 0 AND b.expiry < ?
       ORDER BY b.expiry ASC, p.name COLLATE NOCASE LIMIT 40`
    )
      .bind(today)
      .all(),
  ]);
  return c.json({
    today,
    lowStock: low.results,
    reorderNotSet: notSet.results,
    outOfStock: out.results,
    nearExpiry: near.results,
    expired: expired.results,
  });
});

stockRoutes.get("/reports/reconciliation", guard("reports"), async (c) => {
  const mismatches = await c.env.DB.prepare(
    `SELECT b.id AS batch_id, b.batch_no, b.expiry, b.qty_on_hand_base,
            p.name, p.pack_size, p.unit_label,
            COALESCE(SUM(m.qty_base), 0) AS ledger_qty_base
     FROM batches b
     JOIN products p ON p.id = b.product_id
     LEFT JOIN stock_movements m ON m.batch_id = b.id
     GROUP BY b.id
     HAVING b.qty_on_hand_base <> ledger_qty_base
     ORDER BY p.name COLLATE NOCASE, b.expiry`
  ).all();
  const totals = await c.env.DB.prepare(
    `SELECT COUNT(*) AS batches, COALESCE(SUM(qty_on_hand_base), 0) AS qty_base FROM batches`
  ).first<{ batches: number; qty_base: number }>();
  return c.json({
    ok: mismatches.results.length === 0,
    mismatches: mismatches.results,
    batches: totals?.batches ?? 0,
    qtyBase: totals?.qty_base ?? 0,
  });
});

stockRoutes.get("/reports/day", guard("reports"), async (c) => {
  const requested = c.req.query("date");
  const date =
    requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayInShop();
  const summary = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM sales
        WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
       + COALESCE((SELECT SUM(bills) FROM sales_daily_totals WHERE day = ?), 0) AS bills,
       (SELECT COALESCE(SUM(total_paise), 0) FROM sales
        WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
       + COALESCE((SELECT SUM(total_paise) FROM sales_daily_totals WHERE day = ?), 0) AS total_paise,
       (SELECT COALESCE(SUM(tax_paise), 0) FROM sales
        WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
       + COALESCE((SELECT SUM(tax_paise) FROM sales_daily_totals WHERE day = ?), 0) AS tax_paise,
       (SELECT COALESCE(SUM(discount_paise), 0) FROM sales
        WHERE status = 'completed' AND substr(created_at, 1, 10) = ?)
       + COALESCE((SELECT SUM(discount_paise) FROM sales_daily_totals WHERE day = ?), 0)
         AS discount_paise`
  )
    .bind(date, date, date, date, date, date, date, date)
    .first();
  const byMethod = await c.env.DB.prepare(
    `SELECT method, SUM(count) AS count, SUM(amount_paise) AS amount_paise
     FROM (
       SELECT p.method AS method, COUNT(*) AS count,
              COALESCE(SUM(p.amount_paise), 0) AS amount_paise
       FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE s.status = 'completed' AND substr(s.created_at, 1, 10) = ?
       GROUP BY p.method
       UNION ALL
       SELECT method, count, amount_paise FROM sales_daily_methods WHERE day = ?
     )
     GROUP BY method`
  )
    .bind(date, date)
    .all();
  const cancelled = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM sales
     WHERE status = 'cancelled' AND substr(created_at, 1, 10) = ?`
  )
    .bind(date)
    .first<{ count: number }>();
  const bySaleType = await c.env.DB.prepare(
    `SELECT sale_type, COUNT(*) AS count, COALESCE(SUM(total_paise), 0) AS total_paise,
            COALESCE(SUM(delivery_charge_paise), 0) AS delivery_paise
     FROM sales
     WHERE status = 'completed' AND substr(created_at, 1, 10) = ?
     GROUP BY sale_type ORDER BY sale_type`
  )
    .bind(date)
    .all();
  return c.json({
    date,
    summary,
    byMethod: byMethod.results,
    bySaleType: bySaleType.results,
    cancelled: cancelled?.count ?? 0,
  });
});

