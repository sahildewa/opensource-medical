import { Hono } from "hono";
import { audit, guard } from "../auth";
import type { AppEnv } from "../env";
import {
  DECREMENT_BATCH_SQL,
} from "../../shared/stock";
import {
  isPurchaseReturnReason,
  isWriteoffReason,
  PURCHASE_RETURN_REASONS,
  validateStockQty,
  WRITEOFF_REASONS,
} from "../../shared/returns";
import {
  actor,
  asInt,
  asMoney,
  asString,
  bad,
  optionalString,
  readJson,
  todayInShop,
} from "./helpers";
import { confirmationAudit, verifyActionConfirmation } from "./confirm";

export const returnRoutes = new Hono<AppEnv>();

type BatchRow = {
  id: number;
  product_id: number;
  supplier_id: number | null;
  batch_no: string;
  expiry: string;
  qty_on_hand_base: number;
  purchase_rate_paise_per_pack: number;
  pack_size: number;
  product_name: string;
  unit_label: string;
};

async function loadBatch(db: D1Database, id: number): Promise<BatchRow | null> {
  return db
    .prepare(
      `SELECT b.id, b.product_id, b.supplier_id, b.batch_no, b.expiry,
              b.qty_on_hand_base, b.purchase_rate_paise_per_pack,
              p.pack_size, p.name AS product_name, p.unit_label
       FROM batches b JOIN products p ON p.id = b.product_id
       WHERE b.id = ?`
    )
    .bind(id)
    .first<BatchRow>();
}

async function nextNumber(
  db: D1Database,
  counter: string,
  prefix: string
): Promise<string> {
  const row = await db
    .prepare(
      `INSERT INTO counters (name, value) VALUES (?, 1)
       ON CONFLICT(name) DO UPDATE SET value = counters.value + 1
       RETURNING value`
    )
    .bind(counter)
    .first<{ value: number }>();
  const serial = String(row?.value ?? 1).padStart(5, "0");
  return `${prefix}-${todayInShop().replace(/-/g, "")}-${serial}`;
}

export async function getSupplierReturn(db: D1Database, id: number) {
  return db
    .prepare(
      `SELECT r.*, s.name AS supplier_name, s.phone AS supplier_phone,
              s.gstin AS supplier_gstin, s.address AS supplier_address,
              p.name AS product_name, p.pack_size, p.unit_label,
              b.batch_no, b.expiry,
              u.name AS user_name,
              (SELECT COALESCE(SUM(pu.total_paise), 0) FROM purchases pu
               WHERE pu.supplier_id = r.supplier_id)
              - (SELECT COALESCE(SUM(cr.credit_amount_paise), 0) FROM supplier_returns cr
                 WHERE cr.supplier_id = r.supplier_id AND cr.status = 'credit_received')
              AS supplier_balance_paise
       FROM supplier_returns r
       JOIN suppliers s ON s.id = r.supplier_id
       JOIN products p ON p.id = r.product_id
       JOIN batches b ON b.id = r.batch_id
       LEFT JOIN users u ON u.id = r.user_id
       WHERE r.id = ?`
    )
    .bind(id)
    .first();
}

returnRoutes.get("/supplier-returns", guard("stock"), async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT r.*, s.name AS supplier_name, p.name AS product_name,
            p.pack_size, p.unit_label, b.batch_no, b.expiry,
            (SELECT COALESCE(SUM(pu.total_paise), 0) FROM purchases pu
             WHERE pu.supplier_id = r.supplier_id)
            - (SELECT COALESCE(SUM(cr.credit_amount_paise), 0) FROM supplier_returns cr
               WHERE cr.supplier_id = r.supplier_id AND cr.status = 'credit_received')
            AS supplier_balance_paise
     FROM supplier_returns r
     JOIN suppliers s ON s.id = r.supplier_id
     JOIN products p ON p.id = r.product_id
     JOIN batches b ON b.id = r.batch_id
     ORDER BY r.id DESC LIMIT 100`
  ).all();
  return c.json({ returns: result.results });
});

returnRoutes.get("/supplier-returns/:id", guard("stock"), async (c) => {
  const id = asInt(c.req.param("id"), "Debit note id", { min: 1 });
  const detail = await getSupplierReturn(c.env.DB, id);
  if (!detail) bad("Debit note not found", 404);
  return c.json({ return: detail });
});

returnRoutes.post("/supplier-returns", guard("stock"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const batchId = asInt(raw.batchId, "Batch", { min: 1 });
  const qtyBase = asInt(raw.qtyBase, "Quantity", { min: 1, max: 1_000_000 });
  const batch = await loadBatch(c.env.DB, batchId);
  if (!batch) bad("Batch not found", 404);

  const qtyProblem = validateStockQty(qtyBase, batch.qty_on_hand_base);
  if (qtyProblem) bad(qtyProblem, 409);

  const reason = asString(raw.returnReason, "Reason", { max: 40 });
  if (!isPurchaseReturnReason(reason)) {
    bad(`Reason must be one of: ${PURCHASE_RETURN_REASONS.join(", ")}`);
  }
  const note = optionalString(raw.note, "Note", 300);

  const supplierId =
    raw.supplierId === undefined || raw.supplierId === null
      ? batch.supplier_id
      : asInt(raw.supplierId, "Supplier", { min: 1 });
  if (!supplierId) bad("Choose the supplier this stock is being returned to.");
  const supplier = await c.env.DB.prepare("SELECT id FROM suppliers WHERE id = ?")
    .bind(supplierId)
    .first<{ id: number }>();
  if (!supplier) bad("Supplier not found", 404);

  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "supplier.return",
    allowPasscode: true,
    requireReason: true,
    entity: "supplier_returns",
    entityId: batchId,
  });

  const noteNo = await nextNumber(c.env.DB, "debit_note", "DN");
  const claimValuePaise = Math.round(
    (batch.purchase_rate_paise_per_pack * qtyBase) / batch.pack_size
  );
  const user = actor(c);

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO supplier_returns
         (note_no, supplier_id, product_id, batch_id, qty_base, reason, note,
          claim_value_paise, user_id)
       SELECT ?, ?, b.product_id, b.id, ?, ?, ?, ?, ?
       FROM batches b WHERE b.id = ? AND b.qty_on_hand_base >= ?`
    ).bind(
      noteNo,
      supplierId,
      qtyBase,
      reason,
      note,
      claimValuePaise,
      user.id,
      batchId,
      qtyBase
    ),
    c.env.DB.prepare("UPDATE stock_ops SET allow_expired = 1 WHERE id = 1"),
    c.env.DB.prepare(DECREMENT_BATCH_SQL).bind(qtyBase, batchId, qtyBase),
    c.env.DB.prepare(
      `INSERT INTO stock_movements
         (product_id, batch_id, qty_base, kind, ref_type, ref_id, user_id, note)
       SELECT product_id, batch_id, -qty_base, 'purchase_return',
              'supplier_return', id, user_id, ?
       FROM supplier_returns WHERE note_no = ?`
    ).bind(note ? `${reason}: ${note}` : reason, noteNo),
    c.env.DB.prepare("UPDATE stock_ops SET allow_expired = 0 WHERE id = 1"),
  ];

  const results = await c.env.DB.batch(statements);
  if (!results[0]?.meta.changes) {
    bad("Only the quantity on hand can be returned. Refresh stock and retry.", 409);
  }

  const created = await c.env.DB.prepare(
    "SELECT id FROM supplier_returns WHERE note_no = ?"
  )
    .bind(noteNo)
    .first<{ id: number }>();
  await audit(
    c,
    "supplier.returned",
    "supplier_returns",
    created?.id,
    confirmationAudit(confirmation, {
      noteNo,
      batchId,
      qtyBase,
      reason,
      claimValuePaise,
    })
  );
  return c.json({ return: await getSupplierReturn(c.env.DB, created!.id) }, 201);
});

returnRoutes.patch("/supplier-returns/:id/credit", guard("stock"), async (c) => {
  const id = asInt(c.req.param("id"), "Debit note id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c);
  const creditAmountPaise =
    raw.creditAmountPaise === undefined || raw.creditAmountPaise === null
      ? 0
      : asMoney(raw.creditAmountPaise, "Credit amount");

  const result = await c.env.DB.prepare(
    `UPDATE supplier_returns
     SET status = 'credit_received', credit_amount_paise = ?, credit_received_at = ?
     WHERE id = ? AND status = 'sent'`
  )
    .bind(creditAmountPaise, new Date().toISOString(), id)
    .run();
  if (!result.meta.changes) bad("This debit note is already marked as credited", 409);

  await audit(
    c,
    "supplier.credit_received",
    "supplier_returns",
    id,
    JSON.stringify({ creditAmountPaise, result: "ok" })
  );
  return c.json({ return: await getSupplierReturn(c.env.DB, id) });
});

returnRoutes.post("/writeoffs", guard("stock"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const batchId = asInt(raw.batchId, "Batch", { min: 1 });
  const qtyBase = asInt(raw.qtyBase, "Quantity", { min: 1, max: 1_000_000 });
  const batch = await loadBatch(c.env.DB, batchId);
  if (!batch) bad("Batch not found", 404);

  const qtyProblem = validateStockQty(qtyBase, batch.qty_on_hand_base);
  if (qtyProblem) bad(qtyProblem, 409);

  const reason = asString(raw.stockReason, "Reason", { max: 40 });
  if (!isWriteoffReason(reason)) {
    bad(`Reason must be one of: ${WRITEOFF_REASONS.join(", ")}`);
  }
  const note = optionalString(raw.note, "Note", 300);

  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "stock.writeoff",
    allowPasscode: true,
    requireReason: true,
    entity: "stock_writeoffs",
    entityId: batchId,
  });

  const ref = await nextNumber(c.env.DB, "writeoff", "WO");
  const user = actor(c);

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO stock_writeoffs (ref, product_id, batch_id, qty_base, reason, note, user_id)
       SELECT ?, b.product_id, b.id, ?, ?, ?, ?
       FROM batches b WHERE b.id = ? AND b.qty_on_hand_base >= ?`
    ).bind(ref, qtyBase, reason, note, user.id, batchId, qtyBase),
    c.env.DB.prepare("UPDATE stock_ops SET allow_expired = 1 WHERE id = 1"),
    c.env.DB.prepare(DECREMENT_BATCH_SQL).bind(qtyBase, batchId, qtyBase),
    c.env.DB.prepare(
      `INSERT INTO stock_movements
         (product_id, batch_id, qty_base, kind, ref_type, ref_id, user_id, note)
       SELECT product_id, batch_id, -qty_base, 'writeoff',
              'stock_writeoff', id, user_id, ?
       FROM stock_writeoffs WHERE ref = ?`
    ).bind(note ? `${reason}: ${note}` : reason, ref),
    c.env.DB.prepare("UPDATE stock_ops SET allow_expired = 0 WHERE id = 1"),
  ];

  const results = await c.env.DB.batch(statements);
  if (!results[0]?.meta.changes) {
    bad("Only the quantity on hand can be written off. Refresh stock and retry.", 409);
  }

  await audit(
    c,
    "stock.written_off",
    "stock_writeoffs",
    ref,
    confirmationAudit(confirmation, { batchId, qtyBase, reason })
  );
  return c.json({ ref, batchId, qtyBase, reason }, 201);
});
