import { Hono } from "hono";
import { guard, randomToken } from "../auth";
import type { AppEnv } from "../env";
import {
  actor,
  asArray,
  asInt,
  asMoney,
  asString,
  bad,
  isConstraintViolation,
  isUniqueViolation,
  loadProductInfos,
  normaliseExpiry,
  optionalString,
  readJson,
  todayInShop,
} from "./helpers";

export const purchaseRoutes = new Hono<AppEnv>();

type PurchaseItemRow = {
  id: number;
  purchase_id: number;
  product_id: number;
  batch_id: number;
  batch_no: string;
  expiry: string;
  qty_base: number;
  free_qty_base: number;
  pack_size: number;
  purchase_rate_paise_per_pack: number;
  mrp_paise_per_pack: number;
  tax_rate_bps: number;
  line_total_paise: number;
  product_name?: string;
  unit_label?: string;
};

async function purchaseDetail(db: D1Database, id: number) {
  const purchase = await db
    .prepare(
      `SELECT p.*, s.name AS supplier_name, u.name AS user_name
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?`
    )
    .bind(id)
    .first();
  if (!purchase) return null;
  const items = await db
    .prepare(
      `SELECT pi.*, pr.name AS product_name, pr.unit_label
       FROM purchase_items pi JOIN products pr ON pr.id = pi.product_id
       WHERE pi.purchase_id = ? ORDER BY pi.id`
    )
    .bind(id)
    .all<PurchaseItemRow>();
  return { purchase, items: items.results };
}

purchaseRoutes.get("/purchases", guard("purchases"), async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT p.*, s.name AS supplier_name,
            (SELECT COUNT(*) FROM purchase_items i WHERE i.purchase_id = p.id) AS item_count
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
     ORDER BY p.id DESC LIMIT 100`
  ).all();
  return c.json({ purchases: result.results });
});

purchaseRoutes.post("/purchases", guard("purchases"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const supplierId = asInt(raw.supplierId, "Supplier", { min: 1 });
  const supplier = await c.env.DB.prepare("SELECT id FROM suppliers WHERE id = ? AND is_active = 1")
    .bind(supplierId)
    .first();
  if (!supplier) bad("Supplier not found", 404);

  const invoiceNo = optionalString(raw.invoiceNo, "Supplier invoice number", 80);
  const invoiceDate =
    optionalString(raw.invoiceDate, "Invoice date", 20) ?? todayInShop();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) bad("Invoice date must be YYYY-MM-DD");

  const headerKey = c.req.header("idempotency-key")?.trim();
  const idempotencyKey =
    headerKey || optionalString(raw.idempotencyKey, "Idempotency key", 120) || randomToken(16);

  const existing = await c.env.DB.prepare(
    "SELECT id FROM purchases WHERE idempotency_key = ?"
  )
    .bind(idempotencyKey)
    .first<{ id: number }>();
  if (existing) {
    return c.json({ ...(await purchaseDetail(c.env.DB, existing.id)), idempotent: true });
  }

  const today = todayInShop();
  const rawItems = asArray<Record<string, unknown>>(raw.items, "Purchase items", 25);
  const parsedItems: {
    productId: number;
    batchNo: string;
    expiry: string;
    qtyBase: number;
    freeQtyBase: number;
    mrpPaisePerPack: number;
    purchaseRatePaisePerPack: number;
  }[] = [];

  for (const item of rawItems) {
    const productId = asInt(item.productId, "Medicine", { min: 1 });
    const qtyBase = asInt(item.qtyBase, "Quantity", { min: 1, max: 1_000_000 });
    const freeQtyBase = asInt(item.freeQtyBase ?? 0, "Free quantity", {
      min: 0,
      max: 1_000_000,
    });
    const expiry = normaliseExpiry(item.expiry);
    if (expiry < today) bad("Cannot receive a batch that is already expired");
    parsedItems.push({
      productId,
      batchNo: asString(item.batchNo, "Batch number", { max: 60 }),
      expiry,
      qtyBase,
      freeQtyBase,
      mrpPaisePerPack: asMoney(item.mrpPaisePerPack, "MRP"),
      purchaseRatePaisePerPack: asMoney(
        item.purchaseRatePaisePerPack ?? 0,
        "Purchase rate"
      ),
    });
  }

  const productIds = [...new Set(parsedItems.map((item) => item.productId))];
  const products = await loadProductInfos(c.env.DB, productIds);
  if (products.length !== productIds.length) {
    bad("One or more medicines were not found", 404);
  }
  const productMap = new Map(products.map((product) => [product.id, product]));

  let totalPaise = 0;
  for (const item of parsedItems) {
    const product = productMap.get(item.productId)!;
    totalPaise += Math.round(
      (item.purchaseRatePaisePerPack * item.qtyBase) / product.pack_size
    );
  }

  const user = actor(c);
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO purchases (supplier_id, invoice_no, invoice_date, total_paise,
         idempotency_key, user_id) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(supplierId, invoiceNo, invoiceDate, totalPaise, idempotencyKey, user.id),
  ];

  for (const item of parsedItems) {
    const product = productMap.get(item.productId)!;
    const stockedQty = item.qtyBase + item.freeQtyBase;
    const lineTotal = Math.round(
      (item.purchaseRatePaisePerPack * item.qtyBase) / product.pack_size
    );

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO batches
           (product_id, supplier_id, batch_no, expiry, qty_on_hand_base,
            mrp_paise_per_pack, purchase_rate_paise_per_pack)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(product_id, batch_no, expiry) DO UPDATE SET
           qty_on_hand_base = qty_on_hand_base + excluded.qty_on_hand_base,
           mrp_paise_per_pack = excluded.mrp_paise_per_pack,
           purchase_rate_paise_per_pack = excluded.purchase_rate_paise_per_pack,
           supplier_id = excluded.supplier_id`
      ).bind(
        item.productId,
        supplierId,
        item.batchNo,
        item.expiry,
        stockedQty,
        item.mrpPaisePerPack,
        item.purchaseRatePaisePerPack
      )
    );

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO stock_movements
           (product_id, batch_id, qty_base, kind, ref_type, ref_id, user_id, note)
         VALUES (?, (SELECT id FROM batches WHERE product_id = ? AND batch_no = ? AND expiry = ?),
           ?, 'purchase', 'purchase',
           (SELECT id FROM purchases WHERE idempotency_key = ?), ?, ?)`
      ).bind(
        item.productId,
        item.productId,
        item.batchNo,
        item.expiry,
        stockedQty,
        idempotencyKey,
        user.id,
        "Received against purchase"
      )
    );

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO purchase_items
           (purchase_id, product_id, batch_id, batch_no, expiry, qty_base,
            free_qty_base, pack_size, purchase_rate_paise_per_pack,
            mrp_paise_per_pack, tax_rate_bps, line_total_paise)
         VALUES ((SELECT id FROM purchases WHERE idempotency_key = ?), ?,
           (SELECT id FROM batches WHERE product_id = ? AND batch_no = ? AND expiry = ?),
           ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        idempotencyKey,
        item.productId,
        item.productId,
        item.batchNo,
        item.expiry,
        item.batchNo,
        item.expiry,
        item.qtyBase,
        item.freeQtyBase,
        product.pack_size,
        item.purchaseRatePaisePerPack,
        item.mrpPaisePerPack,
        product.rate_bps,
        lineTotal
      )
    );
  }

  statements.push(
    c.env.DB.prepare(
      "INSERT INTO idempotency_keys (key, scope, ref_id) VALUES (?, 'purchase', (SELECT id FROM purchases WHERE idempotency_key = ?))"
    ).bind(idempotencyKey, idempotencyKey)
  );

  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const duplicate = await c.env.DB.prepare(
        "SELECT id FROM purchases WHERE idempotency_key = ?"
      )
        .bind(idempotencyKey)
        .first<{ id: number }>();
      if (duplicate) {
        return c.json({ ...(await purchaseDetail(c.env.DB, duplicate.id)), idempotent: true });
      }
    }
    if (isConstraintViolation(error)) bad("Purchase violates a stock constraint", 409);
    throw error;
  }

  const purchase = await c.env.DB.prepare(
    "SELECT id FROM purchases WHERE idempotency_key = ?"
  )
    .bind(idempotencyKey)
    .first<{ id: number }>();
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?, 'purchase.posted', 'purchases', ?, ?)"
  )
    .bind(user.id, String(purchase?.id ?? ""), `${parsedItems.length} lines`)
    .run();

  return c.json(await purchaseDetail(c.env.DB, purchase!.id), 201);
});

