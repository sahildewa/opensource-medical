import { Hono } from "hono";
import { audit, guard } from "../auth";
import type { AppEnv } from "../env";
import {
  earliestArchiveDate,
  RETENTION_NOTICE,
  RETENTION_YEARS,
  safeCutoff,
  validateArchiveRequest,
} from "../../shared/retention";
import { actor, asString, bad, readJson, todayInShop } from "./helpers";
import { confirmationAudit, verifyActionConfirmation } from "./confirm";

export const archiveRoutes = new Hono<AppEnv>();

/* ------------------------------------------------------------------ export */

const DATASETS = [
  "sales",
  "purchases",
  "stock",
  "returns",
  "schedule",
  "suppliers",
  "customers",
  "audit",
] as const;

type Dataset = (typeof DATASETS)[number];

const PAGE_DEFAULT = 500;
const PAGE_MAX = 1000;
const STORAGE_LIMIT_BYTES = 5 * 1024 * 1024 * 1024;

type Range = { from: string; to: string };

function readRange(from: unknown, to: unknown): Range {
  const pick = (value: unknown, fallback: string) =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
      ? value.trim()
      : fallback;
  const range = { from: pick(from, "0000-01-01"), to: pick(to, "9999-12-31") };
  if (range.from > range.to) bad("The start date must be on or before the end date");
  return range;
}

type Query = { sql: string; binds: Array<string | number> };

/**
 * Each dataset is a flat, export-ready shape. `alias` is the primary table so
 * keyset paging can always use `alias.id`.
 */
function datasetSource(
  dataset: Dataset,
  range: Range
): { select: string; where: string; binds: string[]; alias: string } {
  switch (dataset) {
    case "sales":
      return {
        alias: "s",
        select: `SELECT s.id, s.bill_no, s.created_at, s.status, s.payment_status,
                        s.sale_type, s.delivery_charge_paise, s.delivery_address,
                        COALESCE(s.customer_name, c.name, 'Walk-in') AS customer,
                        s.patient_name,
                        COALESCE(s.doctor_name, d.name) AS doctor_name,
                        s.subtotal_paise, s.tax_paise,
                        s.discount_paise, s.total_paise,
                        COALESCE((SELECT SUM(p.amount_paise) FROM payments p
                                  WHERE p.sale_id = s.id), 0) AS paid_paise,
                        COALESCE(u.name, '') AS cashier
                 FROM sales s
                 LEFT JOIN customers c ON c.id = s.customer_id
                 LEFT JOIN doctors d ON d.id = s.doctor_id
                 LEFT JOIN users u ON u.id = s.user_id`,
        where: "WHERE 1 = 1 AND substr(s.created_at, 1, 10) BETWEEN ? AND ?",
        binds: [range.from, range.to],
      };
    case "purchases":
      return {
        alias: "p",
        select: `SELECT p.id, p.invoice_no, p.invoice_date, p.created_at, p.status,
                        s.name AS supplier, p.total_paise,
                        (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS items,
                        COALESCE(u.name, '') AS entered_by
                 FROM purchases p
                 JOIN suppliers s ON s.id = p.supplier_id
                 LEFT JOIN users u ON u.id = p.user_id`,
        where: "WHERE 1 = 1 AND substr(p.created_at, 1, 10) BETWEEN ? AND ?",
        binds: [range.from, range.to],
      };
    case "stock":
      return {
        alias: "b",
        select: `SELECT b.id, p.name AS product, b.batch_no, b.expiry,
                        b.qty_on_hand_base, p.pack_size, p.unit_label,
                        b.mrp_paise_per_pack, b.purchase_rate_paise_per_pack,
                        COALESCE(s.name, '') AS supplier
                 FROM batches b
                 JOIN products p ON p.id = b.product_id
                 LEFT JOIN suppliers s ON s.id = b.supplier_id`,
        where: "WHERE 1 = 1 AND b.qty_on_hand_base > 0",
        binds: [],
      };
    case "returns":
      return {
        alias: "r",
        select: `SELECT r.id, r.ref, r.created_at, s.bill_no, r.total_paise, r.reason,
                        COALESCE(u.name, '') AS recorded_by
                 FROM sale_returns r
                 JOIN sales s ON s.id = r.sale_id
                 LEFT JOIN users u ON u.id = r.user_id`,
        where: "WHERE 1 = 1 AND substr(r.created_at, 1, 10) BETWEEN ? AND ?",
        binds: [range.from, range.to],
      };
    case "schedule":
      return {
        alias: "e",
        select: `SELECT e.id, e.created_at, e.register_no, e.schedule,
                        p.name AS product, s.bill_no, e.patient_name,
                        e.prescriber_name, e.prescriber_reg_no, e.qty_base
                 FROM schedule_register_entries e
                 JOIN products p ON p.id = e.product_id
                 JOIN sales s ON s.id = e.sale_id`,
        where: "WHERE 1 = 1 AND substr(e.created_at, 1, 10) BETWEEN ? AND ?",
        binds: [range.from, range.to],
      };
    case "suppliers":
      return {
        alias: "s",
        select: `SELECT s.id, s.name, s.phone, s.gstin, s.address, s.is_active, s.created_at
                 FROM suppliers s`,
        where: "WHERE 1 = 1",
        binds: [],
      };
    case "customers":
      return {
        alias: "c",
        select: `SELECT c.id, c.name, c.phone, c.address, c.credit_limit_paise, c.created_at
                 FROM customers c`,
        where: "WHERE 1 = 1",
        binds: [],
      };
    case "audit":
      return {
        alias: "a",
        select: `SELECT a.id, a.created_at, a.action, a.entity, a.entity_id,
                        COALESCE(u.name, 'system') AS actor, a.detail
                 FROM audit_log a
                 LEFT JOIN users u ON u.id = a.user_id`,
        where: "WHERE 1 = 1 AND substr(a.created_at, 1, 10) BETWEEN ? AND ?",
        binds: [range.from, range.to],
      };
  }
}

function pageQuery(dataset: Dataset, range: Range, after: number, limit: number): Query {
  const source = datasetSource(dataset, range);
  return {
    sql: `${source.select} ${source.where} AND ${source.alias}.id > ?
          ORDER BY ${source.alias}.id ASC LIMIT ?`,
    binds: [...source.binds, after, limit],
  };
}

function countQuery(dataset: Dataset, range: Range): Query {
  const source = datasetSource(dataset, range);
  return {
    sql: `SELECT COUNT(*) AS count FROM (${source.select} ${source.where})`,
    binds: source.binds,
  };
}

archiveRoutes.get("/export/summary", guard("settings"), async (c) => {
  const range = readRange(c.req.query("from"), c.req.query("to"));
  const counts = await Promise.all(
    DATASETS.map(async (dataset) => {
      const query = countQuery(dataset, range);
      const row = await c.env.DB.prepare(query.sql)
        .bind(...query.binds)
        .first<{ count: number }>();
      return [dataset, row?.count ?? 0] as const;
    })
  );
  const today = todayInShop();
  return c.json({
    range,
    counts: Object.fromEntries(counts),
    earliestArchiveDate: earliestArchiveDate(today),
    retentionNotice: RETENTION_NOTICE,
  });
});

archiveRoutes.get("/export/:dataset", guard("settings"), async (c) => {
  const dataset = c.req.param("dataset") as Dataset;
  if (!DATASETS.includes(dataset)) bad("Unknown data type", 404);
  const range = readRange(c.req.query("from"), c.req.query("to"));
  const after = Math.max(0, Math.trunc(Number(c.req.query("after") ?? 0) || 0));
  const requested = Math.trunc(Number(c.req.query("limit") ?? PAGE_DEFAULT) || PAGE_DEFAULT);
  const limit = Math.min(PAGE_MAX, Math.max(1, requested));

  const query = pageQuery(dataset, range, after, limit);
  const result = await c.env.DB.prepare(query.sql).bind(...query.binds).all();
  const rows = result.results as Array<Record<string, unknown> & { id: number }>;
  const nextCursor = rows.length === limit ? Number(rows[rows.length - 1].id) : null;
  return c.json({ dataset, rows, nextCursor, range });
});

/**
 * Short-lived ticket proving that a fresh export was downloaded in this
 * session. A purge is refused without one.
 */
archiveRoutes.post("/export/ticket", guard("settings"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const range = readRange(raw.from, raw.to);
  const requested = Array.isArray(raw.datasets) ? raw.datasets : [];
  const datasets = requested.filter(
    (entry): entry is Dataset => typeof entry === "string" && DATASETS.includes(entry as Dataset)
  );
  if (datasets.length === 0) bad("Choose at least one data type to export");

  const user = actor(c);
  const ticket = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO export_tickets (id, user_id, session_id, range_from, range_to, datasets)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(ticket, user.id, user.sessionId, range.from, range.to, datasets.join(",")),
    c.env.DB.prepare("DELETE FROM export_tickets WHERE created_at < ?").bind(
      new Date(Date.now() - 7 * 86_400_000).toISOString()
    ),
  ]);
  return c.json({
    ticket,
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    datasets,
    range,
  });
});

archiveRoutes.get("/storage", guard("settings"), async (c) => {
  let usedBytes = 0;
  let estimated = false;
  try {
    const pages = await c.env.DB.prepare("PRAGMA page_count").first<{ page_count: number }>();
    const size = await c.env.DB.prepare("PRAGMA page_size").first<{ page_size: number }>();
    usedBytes = Number(pages?.page_count ?? 0) * Number(size?.page_size ?? 0);
  } catch {
    // PRAGMA is not available on every D1 plan; fall through to an estimate.
  }
  if (!Number.isFinite(usedBytes) || usedBytes <= 0) {
    estimated = true;
    const row = await c.env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM sales) + (SELECT COUNT(*) FROM sale_items) +
              (SELECT COUNT(*) FROM purchases) + (SELECT COUNT(*) FROM purchase_items) +
              (SELECT COUNT(*) FROM batches) + (SELECT COUNT(*) FROM stock_movements) +
              (SELECT COUNT(*) FROM audit_log) + (SELECT COUNT(*) FROM login_events) +
              (SELECT COUNT(*) FROM products) + (SELECT COUNT(*) FROM customers) +
              (SELECT COUNT(*) FROM suppliers) AS rows`
    ).first<{ rows: number }>();
    usedBytes = Math.max(0, row?.rows ?? 0) * 512;
  }
  const percent = Math.min(100, Math.round((usedBytes / STORAGE_LIMIT_BYTES) * 1000) / 10);
  return c.json({
    usedBytes,
    limitBytes: STORAGE_LIMIT_BYTES,
    percent,
    warning: percent >= 70,
    estimated,
  });
});

/* ----------------------------------------------------------------- archive */

const CHUNK = 200;

/**
 * Bills safe to remove: completed (or cancelled) before the cutoff, with no
 * return or Schedule register entry newer than its own retention cutoff, and
 * no outstanding balance (so receivables are never written off by a purge).
 */
/** Builds the eligibility predicate for an alias of `sales`. */
function salesEligible(alias: string): string {
  return `substr(${alias}.created_at, 1, 10) < ?
  AND NOT EXISTS (SELECT 1 FROM sale_returns r
                  WHERE r.sale_id = ${alias}.id AND substr(r.created_at, 1, 10) >= ?)
  AND NOT EXISTS (SELECT 1 FROM schedule_register_entries e
                  WHERE e.sale_id = ${alias}.id AND substr(e.created_at, 1, 10) >= ?)
  AND (${alias}.status = 'cancelled'
       OR COALESCE((SELECT SUM(p.amount_paise) FROM payments p
                    WHERE p.sale_id = ${alias}.id), 0) >= ${alias}.total_paise)`;
}

type PurgeCounts = {
  sales: number;
  purchases: number;
  schedule: number;
  audit: number;
  logins: number;
};

function emptyCounts(): PurgeCounts {
  return { sales: 0, purchases: 0, schedule: 0, audit: 0, logins: 0 };
}

async function purgeCounts(
  db: D1Database,
  salesCutoff: string,
  scheduleCutoff: string,
  before: string
): Promise<PurgeCounts> {
  const [sales, purchases, schedule, auditRows, logins] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS count FROM sales s WHERE ${salesEligible("s")}`)
      .bind(salesCutoff, salesCutoff, scheduleCutoff)
      .first<{ count: number }>(),
    db
      .prepare("SELECT COUNT(*) AS count FROM purchases WHERE substr(created_at, 1, 10) < ?")
      .bind(salesCutoff)
      .first<{ count: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM schedule_register_entries e
         WHERE e.sale_id IN (SELECT s2.id FROM sales s2 WHERE ${salesEligible("s2")})`
      )
      .bind(salesCutoff, salesCutoff, scheduleCutoff)
      .first<{ count: number }>(),
    db
      .prepare("SELECT COUNT(*) AS count FROM audit_log WHERE substr(created_at, 1, 10) < ?")
      .bind(before)
      .first<{ count: number }>(),
    db
      .prepare("SELECT COUNT(*) AS count FROM login_events WHERE substr(created_at, 1, 10) < ?")
      .bind(before)
      .first<{ count: number }>(),
  ]);
  return {
    sales: sales?.count ?? 0,
    purchases: purchases?.count ?? 0,
    schedule: schedule?.count ?? 0,
    audit: auditRows?.count ?? 0,
    logins: logins?.count ?? 0,
  };
}

archiveRoutes.post("/archive/preview", guard("settings"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const before = typeof raw.before === "string" ? raw.before.trim() : "";
  const today = todayInShop();
  const validation = validateArchiveRequest(before, today);
  const salesCutoff = safeCutoff(
    /^\d{4}-\d{2}-\d{2}$/.test(before) ? before : today,
    today,
    RETENTION_YEARS.financial
  );
  const scheduleCutoff = safeCutoff(
    /^\d{4}-\d{2}-\d{2}$/.test(before) ? before : today,
    today,
    RETENTION_YEARS.scheduleRegister
  );
  // When the date is inside the retention window nothing may be removed, so do
  // not show counts that suggest otherwise.
  const counts = validation.allowed
    ? await purgeCounts(c.env.DB, salesCutoff, scheduleCutoff, before)
    : emptyCounts();
  return c.json({
    allowed: validation.allowed,
    reason: validation.allowed ? null : validation.reason,
    before,
    today,
    earliestArchiveDate: earliestArchiveDate(today),
    retentionNotice: RETENTION_NOTICE,
    cutoffs: { sales: salesCutoff, schedule: scheduleCutoff, audit: before || today },
    counts,
  });
});

archiveRoutes.post("/archive/purge", guard("settings"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const before = asString(raw.before, "Date", { max: 10 });
  const confirmation = asString(raw.confirmation, "Confirmation", { max: 12 });
  const ticketId = asString(raw.ticket, "Export ticket", { max: 64 });
  if (confirmation.trim().toUpperCase() !== "DELETE") {
    bad("Type DELETE to confirm the removal.");
  }

  const today = todayInShop();
  const validation = validateArchiveRequest(before, today);
  if (!validation.allowed) bad(validation.reason, 403);

  const user = actor(c);
  const ticket = await c.env.DB.prepare(
    "SELECT id, user_id, session_id, created_at, used_at FROM export_tickets WHERE id = ?"
  )
    .bind(ticketId)
    .first<{
      id: string;
      user_id: number;
      session_id: string;
      created_at: string;
      used_at: string | null;
    }>();
  if (!ticket || ticket.user_id !== user.id || ticket.session_id !== user.sessionId) {
    bad("Download a fresh export before removing records.", 403);
  }
  if (ticket.used_at) bad("This export was already used. Download it again.", 409);
  const age = Date.now() - Date.parse(ticket.created_at);
  if (!Number.isFinite(age) || age > 60 * 60_000) {
    bad("The export is no longer fresh. Download it again.", 403);
  }

  const confirmationCheck = await verifyActionConfirmation(c, raw, {
    action: "archive.purge",
    allowPasscode: false,
    entity: "archive",
    entityId: ticketId,
  });

  const db = c.env.DB;
  const salesCutoff = safeCutoff(before, today, RETENTION_YEARS.financial);
  const scheduleCutoff = safeCutoff(before, today, RETENTION_YEARS.scheduleRegister);

  await db
    .prepare(
      `INSERT INTO purge_runs (id, ticket_id, user_id, before)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    )
    .bind(ticketId, ticketId, user.id, before)
    .run();

  const deleted = emptyCounts();
  let more = false;

  /* Completed/cancelled bills: fold money into daily totals, then remove the
     bill and its children in one transaction so totals can never double count. */
  const saleRows = await db
    .prepare(`SELECT s.id FROM sales s WHERE ${salesEligible("s")} ORDER BY s.id LIMIT ?`)
    .bind(salesCutoff, salesCutoff, scheduleCutoff, CHUNK)
    .all<{ id: number }>();

  if (saleRows.results.length > 0) {
    const ids = saleRows.results.map((row) => row.id);
    const marks = ids.map(() => "?").join(", ");
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO sales_daily_totals
             (day, bills, subtotal_paise, tax_paise, discount_paise, total_paise)
           SELECT substr(created_at, 1, 10), COUNT(*),
                  COALESCE(SUM(subtotal_paise), 0), COALESCE(SUM(tax_paise), 0),
                  COALESCE(SUM(discount_paise), 0), COALESCE(SUM(total_paise), 0)
           FROM sales
           WHERE id IN (${marks}) AND status = 'completed'
           GROUP BY substr(created_at, 1, 10)
           ON CONFLICT(day) DO UPDATE SET
             bills = sales_daily_totals.bills + excluded.bills,
             subtotal_paise = sales_daily_totals.subtotal_paise + excluded.subtotal_paise,
             tax_paise = sales_daily_totals.tax_paise + excluded.tax_paise,
             discount_paise = sales_daily_totals.discount_paise + excluded.discount_paise,
             total_paise = sales_daily_totals.total_paise + excluded.total_paise,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
        )
        .bind(...ids),
      db
        .prepare(
          `INSERT INTO sales_daily_methods (day, method, count, amount_paise)
           SELECT substr(s.created_at, 1, 10), p.method, COUNT(*),
                  COALESCE(SUM(p.amount_paise), 0)
           FROM payments p JOIN sales s ON s.id = p.sale_id
           WHERE s.id IN (${marks}) AND s.status = 'completed'
           GROUP BY substr(s.created_at, 1, 10), p.method
           ON CONFLICT(day, method) DO UPDATE SET
             count = sales_daily_methods.count + excluded.count,
             amount_paise = sales_daily_methods.amount_paise + excluded.amount_paise`
        )
        .bind(...ids),
      db
        .prepare(
          `DELETE FROM sale_return_items
           WHERE return_id IN (SELECT id FROM sale_returns WHERE sale_id IN (${marks}))`
        )
        .bind(...ids),
      db.prepare(`DELETE FROM sale_returns WHERE sale_id IN (${marks})`).bind(...ids),
      db.prepare(`DELETE FROM schedule_register_entries WHERE sale_id IN (${marks})`).bind(...ids),
      db.prepare(`DELETE FROM payments WHERE sale_id IN (${marks})`).bind(...ids),
      db.prepare(`DELETE FROM sale_items WHERE sale_id IN (${marks})`).bind(...ids),
      db.prepare(`DELETE FROM sales WHERE id IN (${marks})`).bind(...ids),
    ]);
    deleted.sales = results[7]?.meta.changes ?? ids.length;
    deleted.schedule = results[4]?.meta.changes ?? 0;
  }
  if (saleRows.results.length === CHUNK) more = true;

  const purchaseRows = await db
    .prepare("SELECT id FROM purchases WHERE substr(created_at, 1, 10) < ? ORDER BY id LIMIT ?")
    .bind(salesCutoff, CHUNK)
    .all<{ id: number }>();
  if (purchaseRows.results.length > 0) {
    const ids = purchaseRows.results.map((row) => row.id);
    const marks = ids.map(() => "?").join(", ");
    const results = await db.batch([
      db.prepare(`DELETE FROM purchase_items WHERE purchase_id IN (${marks})`).bind(...ids),
      db.prepare(`DELETE FROM purchases WHERE id IN (${marks})`).bind(...ids),
    ]);
    deleted.purchases = results[1]?.meta.changes ?? ids.length;
  }
  if (purchaseRows.results.length === CHUNK) more = true;

  const auditRows = await db
    .prepare("SELECT id FROM audit_log WHERE substr(created_at, 1, 10) < ? ORDER BY id LIMIT ?")
    .bind(before, CHUNK)
    .all<{ id: number }>();
  if (auditRows.results.length > 0) {
    const ids = auditRows.results.map((row) => row.id);
    const marks = ids.map(() => "?").join(", ");
    const result = await db.prepare(`DELETE FROM audit_log WHERE id IN (${marks})`).bind(...ids).run();
    deleted.audit = result.meta.changes ?? ids.length;
  }
  if (auditRows.results.length === CHUNK) more = true;

  const loginRows = await db
    .prepare("SELECT id FROM login_events WHERE substr(created_at, 1, 10) < ? ORDER BY id LIMIT ?")
    .bind(before, CHUNK)
    .all<{ id: number }>();
  if (loginRows.results.length > 0) {
    const ids = loginRows.results.map((row) => row.id);
    const marks = ids.map(() => "?").join(", ");
    const result = await db
      .prepare(`DELETE FROM login_events WHERE id IN (${marks})`)
      .bind(...ids)
      .run();
    deleted.logins = result.meta.changes ?? ids.length;
  }
  if (loginRows.results.length === CHUNK) more = true;

  // Accumulate this archive run so one audit entry records the whole job.
  await db
    .prepare(
      `UPDATE purge_runs SET
         sales_count = sales_count + ?,
         purchases_count = purchases_count + ?,
         schedule_count = schedule_count + ?,
         audit_count = audit_count + ?,
         login_count = login_count + ?,
         completed_at = CASE WHEN ? = 0 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE completed_at END
       WHERE id = ?`
    )
    .bind(
      deleted.sales,
      deleted.purchases,
      deleted.schedule,
      deleted.audit,
      deleted.logins,
      more ? 1 : 0,
      ticketId
    )
    .run();

  const totals = await db
    .prepare(
      `SELECT sales_count, purchases_count, schedule_count, audit_count, login_count
       FROM purge_runs WHERE id = ?`
    )
    .bind(ticketId)
    .first<{
      sales_count: number;
      purchases_count: number;
      schedule_count: number;
      audit_count: number;
      login_count: number;
    }>();

  if (!more) {
    await db
      .prepare("UPDATE export_tickets SET used_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), ticketId)
      .run();
    await audit(
      c,
      "archive.purged",
      "archive",
      ticketId,
      confirmationAudit(confirmationCheck, {
        before,
        salesCutoff,
        scheduleCutoff,
        sales: totals?.sales_count ?? 0,
        purchases: totals?.purchases_count ?? 0,
        scheduleEntries: totals?.schedule_count ?? 0,
        auditLogs: totals?.audit_count ?? 0,
        loginEvents: totals?.login_count ?? 0,
      })
    );
  }

  const remaining = more
    ? await purgeCounts(db, salesCutoff, scheduleCutoff, before)
    : emptyCounts();

  return c.json({
    done: !more,
    deleted,
    totals: {
      sales: totals?.sales_count ?? 0,
      purchases: totals?.purchases_count ?? 0,
      schedule: totals?.schedule_count ?? 0,
      audit: totals?.audit_count ?? 0,
      logins: totals?.login_count ?? 0,
    },
    remaining,
    cutoffs: { sales: salesCutoff, schedule: scheduleCutoff, audit: before },
  });
});
