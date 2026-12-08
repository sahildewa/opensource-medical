import { Hono } from "hono";
import { audit, guard, randomToken } from "../auth";
import {
  allocateFefo,
  availableBase,
  type StockLot,
} from "../../shared/fefo";
import { lineGrossPaise, splitInclusiveTax } from "../../shared/money";
import { baseToLoose, baseToPacks } from "../../shared/units";
import {
  BillingRuleError,
  computeBillTotals,
  DEFAULT_MAX_ROUNDOFF_PAISE,
  storedDiscountPaise,
  type DiscountInput,
} from "../../shared/billing";
import { validateSaleType } from "../../shared/saleType";
import { cancellationMoney, planCancellation } from "../../shared/sales";
import { saleCustomerSnapshot, walkInProblem } from "../../shared/walkIn";
import { confirmationAudit, verifyActionConfirmation } from "./confirm";
import type { AppEnv, Env } from "../env";
import {
  actor,
  asArray,
  asInt,
  asMoney,
  asString,
  bad,
  isConstraintViolation,
  isExpiredBatchViolation,
  isUniqueViolation,
  getSettings,
  loadLots,
  loadProductInfos,
  optionalString,
  readJson,
  todayInShop,
} from "./helpers";

export const salesRoutes = new Hono<AppEnv>();

const PAYMENT_METHODS = ["cash", "upi", "card", "credit"] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

type CartLine = { productId: number; qtyBase: number };

type PlanAllocation = {
  batchId: number;
  batchNo: string;
  expiry: string;
  qtyBase: number;
  qtyPacks: number;
  qtyLoose: number;
  mrpPaisePerPack: number;
  grossPaise: number;
  taxPaise: number;
  rateBps: number;
};

type PlanLine = {
  productId: number;
  productName: string;
  packSize: number;
  unitLabel: string;
  schedule: string;
  qtyBase: number;
  grossPaise: number;
  taxPaise: number;
  allocations: PlanAllocation[];
};

type SalePlan = {
  lines: PlanLine[];
  totalPaise: number;
  taxPaise: number;
};

function normaliseCart(raw: unknown): CartLine[] {
  const items = asArray<Record<string, unknown>>(raw, "Bill items", 60);
  const merged = new Map<number, number>();
  for (const item of items) {
    const productId = asInt(item.productId, "Medicine", { min: 1 });
    const qtyBase = asInt(item.qtyBase, "Quantity", { min: 1, max: 1_000_000 });
    merged.set(productId, (merged.get(productId) ?? 0) + qtyBase);
  }
  if (merged.size > 30) bad("A bill can contain at most 30 different medicines");
  return [...merged.entries()].map(([productId, qtyBase]) => ({ productId, qtyBase }));
}

async function buildSalePlan(
  env: Env,
  cart: CartLine[],
  today: string
): Promise<SalePlan> {
  const ids = cart.map((line) => line.productId);
  const products = await loadProductInfos(env.DB, ids);
  if (products.length !== ids.length) {
    bad("One or more medicines are not available", 404);
  }
  const productMap = new Map(products.map((product) => [product.id, product]));
  const lots = await loadLots(env.DB, ids);
  const lotsByProduct = new Map<number, typeof lots>();
  for (const lot of lots) {
    const list = lotsByProduct.get(lot.product_id) ?? [];
    list.push(lot);
    lotsByProduct.set(lot.product_id, list);
  }

  const lines: PlanLine[] = [];
  for (const line of cart) {
    const product = productMap.get(line.productId)!;
    const productLots = lotsByProduct.get(product.id) ?? [];
    const stockLots: StockLot[] = productLots.map((lot) => ({
      batchId: lot.batch_id,
      expiry: lot.expiry,
      qtyOnHandBase: lot.qty_on_hand_base,
    }));
    const allocation = allocateFefo(stockLots, line.qtyBase, today);
    if (allocation.shortfallBase > 0) {
      bad(
        `Not enough sellable stock for ${product.name}. Available: ${availableBase(
          stockLots,
          today
        )} ${product.unit_label}(s).`,
        409
      );
    }

    const lotMap = new Map(productLots.map((lot) => [lot.batch_id, lot]));
    const allocations: PlanAllocation[] = allocation.allocations.map((part) => {
      const lot = lotMap.get(part.batchId)!;
      const gross = lineGrossPaise(lot.mrp_paise_per_pack, part.qtyBase, product.pack_size);
      const tax = splitInclusiveTax(gross, product.rate_bps);
      return {
        batchId: part.batchId,
        batchNo: lot.batch_no,
        expiry: lot.expiry,
        qtyBase: part.qtyBase,
        qtyPacks: baseToPacks(part.qtyBase, product.pack_size),
        qtyLoose: baseToLoose(part.qtyBase, product.pack_size),
        mrpPaisePerPack: lot.mrp_paise_per_pack,
        grossPaise: gross,
        taxPaise: tax.taxPaise,
        rateBps: product.rate_bps,
      };
    });

    lines.push({
      productId: product.id,
      productName: product.name,
      packSize: product.pack_size,
      unitLabel: product.unit_label,
      schedule: product.schedule,
      qtyBase: line.qtyBase,
      grossPaise: allocations.reduce((sum, part) => sum + part.grossPaise, 0),
      taxPaise: allocations.reduce((sum, part) => sum + part.taxPaise, 0),
      allocations,
    });
  }

  const totalPaise = lines.reduce((sum, line) => sum + line.grossPaise, 0);
  const taxPaise = lines.reduce((sum, line) => sum + line.taxPaise, 0);
  return { lines, totalPaise, taxPaise };
}

type SaleRow = Record<string, unknown> & { id: number };

export async function getSaleDetail(db: D1Database, id: number) {
  const sale = await db
    .prepare(
      `SELECT s.*, COALESCE(s.customer_name, c.name) AS customer_name,
              COALESCE(s.customer_phone, c.phone) AS customer_phone,
              COALESCE(s.doctor_name, d.name) AS doctor_name,
              COALESCE(s.doctor_reg_no, d.registration_no) AS doctor_reg_no,
              u.name AS cashier_name
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN doctors d ON d.id = s.doctor_id
       LEFT JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .bind(id)
    .first<SaleRow>();
  if (!sale) return null;
  const [items, payments, schedule, cancellation] = await Promise.all([
    db
      .prepare(
        `SELECT i.*, p.unit_label AS unit_label
         FROM sale_items i LEFT JOIN products p ON p.id = i.product_id
         WHERE i.sale_id = ? ORDER BY i.id`
      )
      .bind(id)
      .all(),
    db
      .prepare("SELECT * FROM payments WHERE sale_id = ? ORDER BY id")
      .bind(id)
      .all(),
    db
      .prepare(
        "SELECT * FROM schedule_register_entries WHERE sale_id = ? ORDER BY id"
      )
      .bind(id)
      .all(),
    db
      .prepare("SELECT * FROM sale_cancellations WHERE sale_id = ?")
      .bind(id)
      .first(),
  ]);
  return {
    sale,
    items: items.results,
    payments: payments.results,
    schedule: schedule.results,
    cancellation: cancellation ?? null,
  };
}

salesRoutes.post("/sales/preview", guard("sales"), async (c) => {
  const body = await readJson<Record<string, unknown>>(c);
  const cart = normaliseCart(body.items);
  const today = todayInShop();
  const plan = await buildSalePlan(c.env, cart, today);
  const settings = await getSettings(c.env.DB);
  const configured = Number(settings.max_roundoff_paise);
  return c.json({
    today,
    lines: plan.lines,
    totalPaise: plan.totalPaise,
    taxPaise: plan.taxPaise,
    maxRoundOffPaise:
      Number.isFinite(configured) && configured >= 0
        ? Math.trunc(configured)
        : DEFAULT_MAX_ROUNDOFF_PAISE,
  });
});

salesRoutes.post("/sales", guard("sales"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const cart = normaliseCart(raw.items);
  const today = todayInShop();
  const key =
    c.req.header("idempotency-key")?.trim() ||
    optionalString(raw.idempotencyKey, "Idempotency key", 120) ||
    randomToken(16);

  const existing = await c.env.DB.prepare(
    "SELECT id FROM sales WHERE idempotency_key = ?"
  )
    .bind(key)
    .first<{ id: number }>();
  if (existing) {
    return c.json({ ...(await getSaleDetail(c.env.DB, existing.id)), idempotent: true });
  }

  const plan = await buildSalePlan(c.env, cart, today);

  const customerId =
    raw.customerId === null || raw.customerId === undefined
      ? null
      : asInt(raw.customerId, "Customer", { min: 1 });
  const customer = customerId
    ? await c.env.DB.prepare(
        "SELECT id, name, phone FROM customers WHERE id = ? AND is_active = 1"
      )
        .bind(customerId)
        .first<{ id: number; name: string; phone: string | null }>()
    : null;
  if (customerId && !customer) bad("Customer not found", 404);

  // A walk-in name/phone is a note on this bill only. It never creates a
  // customer record and is ignored when a saved customer is selected.
  const walkInIssue = customerId ? null : walkInProblem(raw.walkInName, raw.walkInPhone);
  if (walkInIssue) bad(walkInIssue.message, 422);
  const customerSnapshot = saleCustomerSnapshot({
    customer,
    walkInName: raw.walkInName,
    walkInPhone: raw.walkInPhone,
  });

  const saleType = asString(raw.saleType ?? "counter", "Sale type", { max: 20 });
  const deliveryAddress = optionalString(raw.deliveryAddress, "Delivery address", 300);
  const deliveryChargePaise = asMoney(raw.deliveryChargePaise ?? 0, "Delivery charge");
  if (saleType !== "home_delivery" && deliveryChargePaise > 0) {
    bad("A delivery charge applies only to a home delivery");
  }
  const saleTypeProblem = validateSaleType({
    saleType,
    hasCustomer: Boolean(customerId),
    customerPhone: customer?.phone ?? null,
    deliveryAddress,
  });
  if (saleTypeProblem) bad(saleTypeProblem.message, 422);

  const doctorId =
    raw.doctorId === null || raw.doctorId === undefined
      ? null
      : asInt(raw.doctorId, "Doctor", { min: 1 });
  const doctor = doctorId
    ? await c.env.DB.prepare(
        "SELECT id, name, registration_no FROM doctors WHERE id = ? AND is_active = 1"
      )
        .bind(doctorId)
        .first<{ id: number; name: string; registration_no: string | null }>()
    : null;
  if (doctorId && !doctor) bad("Doctor not found", 404);

  const patientName = optionalString(raw.patientName, "Patient name", 160);
  const patientPhone = optionalString(raw.patientPhone, "Patient phone", 40);
  const prescriptionNo = optionalString(raw.prescriptionNo, "Prescription number", 80);
  const prescriberName = optionalString(raw.prescriberName, "Prescriber name", 160);
  const prescriberRegNo = optionalString(
    raw.prescriberRegNo,
    "Prescriber registration number",
    80
  );

  const registerLines = plan.lines.filter(
    (line) => line.schedule === "H1" || line.schedule === "X"
  );
  if (registerLines.length > 0) {
    if (!patientName) bad("Patient name is required for Schedule H1/X medicines");
    if (!prescriberName || !prescriberRegNo) {
      bad("Prescriber name and registration number are required for Schedule H1/X medicines");
    }
  }
  if (plan.lines.some((line) => line.schedule === "H") && !doctorId && !prescriptionNo) {
    bad("A doctor or prescription number is required for Schedule H medicines");
  }

  const methodRaw = asString(raw.paymentMethod ?? "cash", "Payment method", {
    max: 20,
  }) as PaymentMethod;
  if (!PAYMENT_METHODS.includes(methodRaw)) {
    bad("Payment method must be cash, upi, card or credit");
  }

  if (methodRaw === "credit" && raw.paidPaise !== undefined && raw.paidPaise !== null) {
    const creditPayment = asInt(raw.paidPaise, "Amount paid", { min: 0, max: 100_000_000 });
    if (creditPayment > 0) bad("A credit bill cannot also take a payment");
  }

  let discount: DiscountInput | null = null;
  if (raw.discount !== undefined && raw.discount !== null) {
    if (typeof raw.discount !== "object") bad("Discount must be an amount or a percentage");
    const entry = raw.discount as Record<string, unknown>;
    const mode = asString(entry.mode, "Discount type", { max: 10 });
    if (mode !== "amount" && mode !== "percent") {
      bad("Discount type must be amount or percent");
    }
    const value = Number(entry.value);
    if (!Number.isFinite(value) || value < 0) bad("Enter a valid discount");
    discount = { mode, value };
  }

  const settings = await getSettings(c.env.DB);
  const configuredRoundOff = Number(settings.max_roundoff_paise);
  const maxRoundOffPaise = Number.isFinite(configuredRoundOff) && configuredRoundOff >= 0
    ? Math.trunc(configuredRoundOff)
    : DEFAULT_MAX_ROUNDOFF_PAISE;

  let bill;
  try {
    bill = computeBillTotals({
      grossPaise: plan.totalPaise,
      taxPaise: plan.taxPaise,
      discount,
      deliveryChargePaise: saleType === "home_delivery" ? deliveryChargePaise : 0,
      paidPaise:
        raw.paidPaise === undefined || raw.paidPaise === null
          ? null
          : asInt(raw.paidPaise, "Amount paid", { min: 0, max: 100_000_000 }),
      paymentMethod: methodRaw,
      maxRoundOffPaise,
      hasCustomer: Boolean(customerId),
    });
  } catch (error) {
    if (error instanceof BillingRuleError) bad(error.message, 422);
    throw error;
  }

  const paidPaise = bill.paidPaise;
  const paymentStatus = bill.paymentStatus;
  const discountPaise = storedDiscountPaise(bill);

  const user = actor(c);
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO sales
         (bill_no, customer_id, doctor_id, patient_name, patient_phone,
          prescription_no, customer_name, customer_phone, doctor_name, doctor_reg_no,
          subtotal_paise, tax_paise, discount_paise, total_paise,
          delivery_charge_paise, sale_type, delivery_address,
          payment_status, status, idempotency_key, user_id)
       VALUES (('INV-' || strftime('%Y%m%d','now') || '-' ||
         printf('%05d', COALESCE((SELECT value FROM counters WHERE name = 'sale'), 0) + 1)),
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
    ).bind(
      customerId,
      doctorId,
      patientName,
      patientPhone,
      prescriptionNo,
      customerSnapshot.name,
      customerSnapshot.phone,
      doctor?.name ?? null,
      doctor?.registration_no ?? null,
      bill.taxablePaise,
      bill.taxPaise,
      discountPaise,
      bill.totalPaise,
      bill.deliveryChargePaise,
      saleType,
      saleType === "home_delivery" ? deliveryAddress : null,
      paymentStatus,
      key,
      user.id
    ),
    c.env.DB.prepare(
      `INSERT INTO counters (name, value) VALUES ('sale', 1)
       ON CONFLICT(name) DO UPDATE SET value = counters.value + 1`
    ),
  ];

  for (const line of plan.lines) {
    for (const part of line.allocations) {
      statements.push(
        c.env.DB.prepare(
          "UPDATE batches SET qty_on_hand_base = qty_on_hand_base - ? WHERE id = ?"
        ).bind(part.qtyBase, part.batchId)
      );
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO sale_items
             (sale_id, product_id, batch_id, product_name, batch_no, expiry, qty_base,
              qty_packs, qty_loose, pack_size, mrp_paise_per_pack, unit_price_paise,
              tax_rate_bps, gross_paise, tax_paise, line_total_paise, schedule,
              prescriber_name, prescriber_reg_no)
           VALUES ((SELECT id FROM sales WHERE idempotency_key = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          key,
          line.productId,
          part.batchId,
          line.productName,
          part.batchNo,
          part.expiry,
          part.qtyBase,
          part.qtyPacks,
          part.qtyLoose,
          line.packSize,
          part.mrpPaisePerPack,
          Math.round(part.mrpPaisePerPack / line.packSize),
          part.rateBps,
          part.grossPaise,
          part.taxPaise,
          part.grossPaise,
          line.schedule,
          prescriberName,
          prescriberRegNo
        )
      );
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO stock_movements
             (product_id, batch_id, qty_base, kind, ref_type, ref_id, user_id)
           VALUES (?, ?, ?, 'sale', 'sale',
             (SELECT id FROM sales WHERE idempotency_key = ?), ?)`
        ).bind(line.productId, part.batchId, -part.qtyBase, key, user.id)
      );

      if (line.schedule === "H1" || line.schedule === "X") {
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO schedule_register_entries
               (sale_id, sale_item_id, product_id, schedule, patient_name,
                prescriber_name, prescriber_reg_no, qty_base, register_no)
             VALUES ((SELECT id FROM sales WHERE idempotency_key = ?),
               (SELECT id FROM sale_items
                WHERE sale_id = (SELECT id FROM sales WHERE idempotency_key = ?)
                  AND batch_id = ? AND product_id = ?),
               ?, ?, ?, ?, ?, ?,
               printf('SR-%06d-%d', (SELECT id FROM sales WHERE idempotency_key = ?), ?))`
          ).bind(
            key,
            key,
            part.batchId,
            line.productId,
            line.productId,
            line.schedule,
            patientName,
            prescriberName,
            prescriberRegNo,
            part.qtyBase,
            key,
            part.batchId
          )
        );
      }
    }
  }

  if (paidPaise > 0) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO payments (sale_id, method, amount_paise, reference)
         VALUES ((SELECT id FROM sales WHERE idempotency_key = ?), ?, ?, ?)`
      ).bind(key, methodRaw, paidPaise, optionalString(raw.paymentReference, "Reference", 80))
    );
  }

  statements.push(
    c.env.DB.prepare(
      "INSERT INTO idempotency_keys (key, scope, ref_id) VALUES (?, 'sale', (SELECT id FROM sales WHERE idempotency_key = ?))"
    ).bind(key, key)
  );

  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const duplicate = await c.env.DB.prepare(
        "SELECT id FROM sales WHERE idempotency_key = ?"
      )
        .bind(key)
        .first<{ id: number }>();
      if (duplicate) {
        return c.json({
          ...(await getSaleDetail(c.env.DB, duplicate.id)),
          idempotent: true,
        });
      }
    }
    if (isExpiredBatchViolation(error)) {
      bad("Expired stock cannot be sold. Refresh the stock and retry.", 409);
    }
    if (isConstraintViolation(error)) {
      bad("Stock changed while billing (another bill took the last unit). Nothing was charged. Retry the bill.", 409);
    }
    throw error;
  }

  const created = await c.env.DB.prepare("SELECT id FROM sales WHERE idempotency_key = ?")
    .bind(key)
    .first<{ id: number }>();
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?, 'sale.completed', 'sales', ?, ?)"
  )
    .bind(
      user.id,
      String(created?.id ?? ""),
      JSON.stringify({
        lines: plan.lines.length,
        discountPaise,
        roundOffPaise: bill.roundOffPaise,
        paymentStatus,
        saleType,
        deliveryChargePaise: bill.deliveryChargePaise,
      })
    )
    .run();

  return c.json(await getSaleDetail(c.env.DB, created!.id), 201);
});

salesRoutes.get("/sales", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const date = (c.req.query("date") ?? "").trim();
  const type = (c.req.query("type") ?? "").trim();
  const like = `%${q}%`;
  const result = await c.env.DB.prepare(
    `SELECT s.id, s.bill_no, s.created_at, s.patient_name, s.total_paise,
            s.tax_paise, s.payment_status, s.status, s.customer_id,
            s.sale_type, s.delivery_charge_paise, s.delivery_address,
            COALESCE(s.customer_name, c.name) AS customer_name,
            (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS item_count,
            s.total_paise - COALESCE((SELECT SUM(p.amount_paise) FROM payments p
              WHERE p.sale_id = s.id), 0) AS due_paise
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
     WHERE (? = '' OR s.bill_no LIKE ? OR COALESCE(s.patient_name, '') LIKE ?
            OR COALESCE(s.customer_name, '') LIKE ?
            OR COALESCE(s.customer_phone, '') LIKE ?)
       AND (? = '' OR substr(s.created_at, 1, 10) = ?)
       AND (? = '' OR s.sale_type = ?)
     ORDER BY s.id DESC LIMIT 100`
  )
    .bind(q, like, like, like, like, date, date, type, type)
    .all();
  return c.json({ sales: result.results });
});

salesRoutes.get("/sales/:id", async (c) => {
  const id = asInt(c.req.param("id"), "Bill id", { min: 1 });
  const detail = await getSaleDetail(c.env.DB, id);
  if (!detail) bad("Bill not found", 404);
  return c.json(detail);
});

salesRoutes.post("/sales/:id/cancel", guard("sales_return"), async (c) => {
  const id = asInt(c.req.param("id"), "Bill id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c).catch(
    () => ({}) as Record<string, unknown>
  );

  const sale = await c.env.DB.prepare("SELECT * FROM sales WHERE id = ?")
    .bind(id)
    .first<{ id: number; status: string; total_paise: number }>();
  if (!sale) bad("Bill not found", 404);
  if (sale.status !== "completed") bad("This bill is already cancelled", 409);

  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "sale.cancel",
    allowPasscode: true,
    requireReason: true,
    entity: "sales",
    entityId: id,
  });
  const reason = confirmation.reason;

  const items = await c.env.DB.prepare(
    "SELECT id, batch_id, qty_base, returned_qty_base, product_id FROM sale_items WHERE sale_id = ?"
  )
    .bind(id)
    .all<{
      id: number;
      batch_id: number;
      qty_base: number;
      returned_qty_base: number;
      product_id: number;
    }>();

  const paymentRows = await c.env.DB.prepare(
    "SELECT method, amount_paise FROM payments WHERE sale_id = ?"
  )
    .bind(id)
    .all<{ method: string; amount_paise: number }>();
  const paidPaise = paymentRows.results.reduce((sum, row) => sum + row.amount_paise, 0);
  const money = cancellationMoney({ totalPaise: sale.total_paise, paidPaise });
  const methods = [...new Set(paymentRows.results.map((row) => row.method))].join(",");
  const lines = planCancellation(
    items.results.map((item) => ({
      id: item.id,
      batchId: item.batch_id,
      qtyBase: item.qty_base,
      returnedQtyBase: item.returned_qty_base,
    }))
  );
  const itemById = new Map(items.results.map((item) => [item.id, item]));

  const user = actor(c);
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      "UPDATE sales SET status = 'cancelled', cancelled_at = ? WHERE id = ?"
    ).bind(new Date().toISOString(), id),
    c.env.DB.prepare(
      `INSERT INTO sale_cancellations
         (sale_id, reason, refund_paise, due_reversed_paise, payment_methods, user_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      reason ?? "Bill cancelled",
      money.refundPaise,
      money.dueReversedPaise,
      methods || null,
      user.id
    ),
  ];

  for (const line of lines) {
    const item = itemById.get(line.saleItemId)!;
    statements.push(
      c.env.DB.prepare("UPDATE batches SET qty_on_hand_base = qty_on_hand_base + ? WHERE id = ?")
        .bind(line.qtyBase, line.batchId)
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO stock_movements
           (product_id, batch_id, qty_base, kind, ref_type, ref_id, user_id, note)
         VALUES (?, ?, ?, 'return', 'sale_cancel', ?, ?, ?)`
      ).bind(
        item.product_id,
        line.batchId,
        line.qtyBase,
        id,
        user.id,
        reason ?? "Bill cancelled"
      )
    );
  }

  await c.env.DB.batch(statements);
  await audit(
    c,
    "sale.cancelled",
    "sales",
    id,
    confirmationAudit(confirmation, {
      linesRestored: lines.length,
      refundPaise: money.refundPaise,
      dueReversedPaise: money.dueReversedPaise,
    })
  );
  return c.json(await getSaleDetail(c.env.DB, id));
});

salesRoutes.post("/sales/:id/return", guard("sales_return"), async (c) => {
  const saleId = asInt(c.req.param("id"), "Bill id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c);
  const reason = optionalString(raw.reason, "Reason", 300);
  const requested = asArray<Record<string, unknown>>(raw.items, "Return items", 40);

  const sale = await c.env.DB.prepare("SELECT * FROM sales WHERE id = ?")
    .bind(saleId)
    .first<{ id: number; status: string }>();
  if (!sale) bad("Bill not found", 404);
  if (sale.status !== "completed") bad("Cannot return against a cancelled bill", 409);

  const itemRows = await c.env.DB.prepare("SELECT * FROM sale_items WHERE sale_id = ?")
    .bind(saleId)
    .all<{
      id: number;
      sale_id: number;
      product_id: number;
      batch_id: number;
      qty_base: number;
      returned_qty_base: number;
      line_total_paise: number;
    }>();
  const itemMap = new Map(itemRows.results.map((item) => [item.id, item]));

  const merged = new Map<number, number>();
  for (const entry of requested) {
    const saleItemId = asInt(entry.saleItemId, "Bill line", { min: 1 });
    const qty = asInt(entry.qtyBase, "Return quantity", { min: 1 });
    merged.set(saleItemId, (merged.get(saleItemId) ?? 0) + qty);
  }
  if (merged.size === 0) bad("Select at least one item to return");

  const lines: { item: (typeof itemRows.results)[number]; qty: number; refund: number }[] = [];
  let totalRefund = 0;
  for (const [saleItemId, qty] of merged) {
    const item = itemMap.get(saleItemId);
    if (!item) bad("One of the return lines does not belong to this bill", 422);
    const remaining = item.qty_base - item.returned_qty_base;
    if (qty > remaining) bad(`Only ${remaining} unit(s) of this line can still be returned`, 409);
    const refund = Math.round((item.line_total_paise * qty) / item.qty_base);
    totalRefund += refund;
    lines.push({ item, qty, refund });
  }

  const ref = randomToken(12);
  const user = actor(c);
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO sale_returns (ref, sale_id, reason, total_paise, user_id)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(ref, saleId, reason, totalRefund, user.id),
  ];

  for (const line of lines) {
    statements.push(
      c.env.DB.prepare("UPDATE batches SET qty_on_hand_base = qty_on_hand_base + ? WHERE id = ?")
        .bind(line.qty, line.item.batch_id)
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO stock_movements
           (product_id, batch_id, qty_base, kind, ref_type, ref_id, user_id, note)
         VALUES (?, ?, ?, 'return', 'sale_return',
           (SELECT id FROM sale_returns WHERE ref = ?), ?, ?)`
      ).bind(
        line.item.product_id,
        line.item.batch_id,
        line.qty,
        ref,
        user.id,
        reason ?? "Sales return"
      )
    );
    statements.push(
      c.env.DB.prepare(
        "UPDATE sale_items SET returned_qty_base = returned_qty_base + ? WHERE id = ?"
      ).bind(line.qty, line.item.id)
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO sale_return_items (return_id, sale_item_id, qty_base, refund_paise)
         VALUES ((SELECT id FROM sale_returns WHERE ref = ?), ?, ?, ?)`
      ).bind(ref, line.item.id, line.qty, line.refund)
    );
  }

  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    if (isConstraintViolation(error)) {
      bad("Return quantity exceeds the sold quantity. Refresh the bill and retry.", 409);
    }
    throw error;
  }

  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?, 'sale.returned', 'sales', ?, ?)"
  )
    .bind(user.id, String(saleId), `${totalRefund} paise refunded`)
    .run();

  return c.json({
    ...(await getSaleDetail(c.env.DB, saleId)),
    return: { ref, totalRefundPaise: totalRefund, lines: lines.length },
  });
});

/* ------------------------------------------------------------- held bills */

salesRoutes.get("/held-bills", guard("sales"), async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT h.id, h.label, h.payload, h.created_at, u.name AS user_name
     FROM held_bills h LEFT JOIN users u ON u.id = h.user_id
     ORDER BY h.id DESC LIMIT 50`
  ).all();
  return c.json({ heldBills: result.results });
});

salesRoutes.post("/held-bills", guard("sales"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const label = asString(raw.label ?? "Held bill", "Label", { max: 120 });
  if (raw.payload === undefined) bad("Nothing to hold");
  const payload = JSON.stringify(raw.payload);
  if (payload.length > 20_000) bad("Held bill is too large");
  const created = await c.env.DB.prepare(
    "INSERT INTO held_bills (label, payload, user_id) VALUES (?, ?, ?) RETURNING id"
  )
    .bind(label, payload, actor(c).id)
    .first<{ id: number }>();
  return c.json({ id: created?.id }, 201);
});

salesRoutes.delete("/held-bills/:id", guard("sales"), async (c) => {
  const id = asInt(c.req.param("id"), "Held bill id", { min: 1 });
  await c.env.DB.prepare("DELETE FROM held_bills WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});
