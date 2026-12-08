import { Hono } from "hono";
import type { AppEnv, Role } from "../env";
import { audit, configuredIterations, guard, hashPassword, hashPin } from "../auth";
import { decideMasterAction, MASTER_KINDS, type MasterKind } from "../../shared/masters";
import { confirmationAudit, verifyActionConfirmation } from "./confirm";
import {
  actor,
  asArray,
  asInt,
  asMoney,
  asString,
  bad,
  getSettings,
  isUniqueViolation,
  optionalString,
  readJson,
  todayInShop,
} from "./helpers";

export const masterRoutes = new Hono<AppEnv>();

const SCHEDULES = ["NONE", "H", "H1", "X"] as const;
const ROLES: Role[] = ["admin", "pharmacist", "cashier"];

type ProductRow = {
  id: number;
  name: string;
  generic_name: string | null;
  manufacturer: string | null;
  pack_size: number;
  unit_label: string;
  schedule: string;
  tax_rate_id: number | null;
  hsn_code: string | null;
  reorder_level_base: number;
  is_active: number;
  rate_bps: number;
  tax_name: string | null;
  sellable_base: number;
};

type ProductBody = {
  name: string;
  genericName: string | null;
  manufacturer: string | null;
  packSize: number;
  unitLabel: string;
  schedule: string;
  taxRateId: number | null;
  hsnCode: string | null;
  reorderLevelBase: number;
  barcodes: string[];
};

function assertSchedule(value: string): string {
  if (!SCHEDULES.includes(value as (typeof SCHEDULES)[number])) {
    bad("Schedule must be NONE, H, H1 or X");
  }
  return value;
}

async function parseProductBody(
  raw: Record<string, unknown>,
  defaultTaxId: number | null
): Promise<ProductBody> {
  const schedule = assertSchedule(
    typeof raw.schedule === "string" ? raw.schedule.toUpperCase() : "NONE"
  );
  const taxRateId =
    raw.taxRateId === null || raw.taxRateId === undefined
      ? defaultTaxId
      : asInt(raw.taxRateId, "Tax rate", { min: 1 });
  const barcodesRaw = raw.barcodes === undefined ? [] : asArray<unknown>(raw.barcodes, "Barcodes", 10);
  const barcodes = [
    ...new Set(
      barcodesRaw
        .map((code) => asString(code, "Barcode", { max: 64 }))
        .filter(Boolean)
    ),
  ];
  return {
    name: asString(raw.name, "Medicine name", { max: 160 }),
    genericName: optionalString(raw.genericName, "Generic name", 160),
    manufacturer: optionalString(raw.manufacturer, "Manufacturer", 160),
    packSize: asInt(raw.packSize ?? 1, "Pack size", { min: 1, max: 10_000 }),
    unitLabel: asString(raw.unitLabel ?? "tablet", "Unit label", { max: 30 }),
    schedule,
    taxRateId,
    hsnCode: optionalString(raw.hsnCode, "HSN code", 30),
    reorderLevelBase: asInt(raw.reorderLevelBase ?? 0, "Reorder level", {
      min: 0,
      max: 1_000_000,
    }),
    barcodes,
  };
}

async function defaultTaxId(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare("SELECT id FROM tax_rates ORDER BY is_default DESC, id ASC LIMIT 1")
    .first<{ id: number }>();
  return row?.id ?? null;
}

async function assertTaxRate(db: D1Database, id: number | null): Promise<void> {
  if (id === null) return;
  const row = await db.prepare("SELECT id FROM tax_rates WHERE id = ?").bind(id).first();
  if (!row) bad("Tax rate not found", 404);
}

async function assertBarcodesFree(
  db: D1Database,
  barcodes: string[],
  exceptProductId?: number
): Promise<void> {
  if (barcodes.length === 0) return;
  const placeholders = barcodes.map(() => "?").join(",");
  const query = exceptProductId
    ? `SELECT barcode FROM product_barcodes WHERE barcode IN (${placeholders}) AND product_id <> ?`
    : `SELECT barcode FROM product_barcodes WHERE barcode IN (${placeholders})`;
  const binds = exceptProductId ? [...barcodes, exceptProductId] : barcodes;
  const row = await db.prepare(query).bind(...binds).first<{ barcode: string }>();
  if (row) bad(`Barcode ${row.barcode} is already assigned to another medicine`, 409);
}

masterRoutes.get("/tax-rates", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT id, name, rate_bps, is_default FROM tax_rates ORDER BY rate_bps ASC"
  ).all();
  return c.json({ taxRates: result.results });
});

masterRoutes.get("/products", async (c) => {
  const today = todayInShop();
  const search = (c.req.query("q") ?? "").trim();
  const like = `%${search}%`;
  const result = await c.env.DB.prepare(
    `SELECT p.*, COALESCE(t.rate_bps, 0) AS rate_bps, t.name AS tax_name,
            COALESCE((SELECT SUM(b.qty_on_hand_base) FROM batches b
                      WHERE b.product_id = p.id AND b.expiry >= ?), 0) AS sellable_base
     FROM products p LEFT JOIN tax_rates t ON t.id = p.tax_rate_id
     WHERE p.is_active = 1
       AND (? = '' OR p.name LIKE ? OR COALESCE(p.generic_name, '') LIKE ?)
     ORDER BY p.name COLLATE NOCASE`
  )
    .bind(today, search, like, like)
    .all<ProductRow>();

  const ids = result.results.map((row) => row.id);
  const barcodeMap = new Map<number, string[]>();
  if (ids.length > 0) {
    const ph = ids.map(() => "?").join(",");
    const barcodes = await c.env.DB.prepare(
      `SELECT product_id, barcode FROM product_barcodes WHERE product_id IN (${ph})`
    )
      .bind(...ids)
      .all<{ product_id: number; barcode: string }>();
    for (const row of barcodes.results) {
      const list = barcodeMap.get(row.product_id) ?? [];
      list.push(row.barcode);
      barcodeMap.set(row.product_id, list);
    }
  }

  return c.json({
    products: result.results.map((row) => ({
      ...row,
      barcodes: barcodeMap.get(row.id) ?? [],
    })),
  });
});

masterRoutes.post("/products", guard("masters"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const body = await parseProductBody(raw, await defaultTaxId(c.env.DB));
  await assertTaxRate(c.env.DB, body.taxRateId);
  await assertBarcodesFree(c.env.DB, body.barcodes);

  const created = await c.env.DB.prepare(
    `INSERT INTO products
       (name, generic_name, manufacturer, pack_size, unit_label, schedule,
        tax_rate_id, hsn_code, reorder_level_base)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
  )
    .bind(
      body.name,
      body.genericName,
      body.manufacturer,
      body.packSize,
      body.unitLabel,
      body.schedule,
      body.taxRateId,
      body.hsnCode,
      body.reorderLevelBase
    )
    .first<{ id: number }>();
  if (!created) bad("Could not create medicine", 500);

  try {
    if (body.barcodes.length > 0) {
      await c.env.DB.batch(
        body.barcodes.map((barcode, index) =>
          c.env.DB.prepare(
            "INSERT INTO product_barcodes (product_id, barcode, is_primary) VALUES (?, ?, ?)"
          ).bind(created.id, barcode, index === 0 ? 1 : 0)
        )
      );
    }
  } catch (error) {
    // Product creation and barcode creation are not in one batch; undo the
    // half-created product so the catalogue never points at a bad record.
    await c.env.DB.prepare("DELETE FROM product_barcodes WHERE product_id = ?")
      .bind(created.id)
      .run();
    await c.env.DB.prepare("DELETE FROM products WHERE id = ?").bind(created.id).run();
    if (isUniqueViolation(error)) bad("One of these barcodes is already in use", 409);
    throw error;
  }

  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, entity_id) VALUES (?, 'product.created', 'products', ?)"
  )
    .bind(actor(c).id, String(created.id))
    .run();
  return c.json({ id: created.id }, 201);
});

masterRoutes.patch("/products/:id", guard("masters"), async (c) => {
  const id = asInt(c.req.param("id"), "Product id", { min: 1 });
  const existing = await c.env.DB.prepare("SELECT * FROM products WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) bad("Medicine not found", 404);

  const raw = await readJson<Record<string, unknown>>(c);
  const body = await parseProductBody(raw, (existing.tax_rate_id as number | null) ?? null);
  await assertTaxRate(c.env.DB, body.taxRateId);
  const hasBarcodeUpdate = raw.barcodes !== undefined;
  if (hasBarcodeUpdate) await assertBarcodesFree(c.env.DB, body.barcodes, id);

  const statements = [
    c.env.DB.prepare(
      `UPDATE products SET name = ?, generic_name = ?, manufacturer = ?, pack_size = ?,
         unit_label = ?, schedule = ?, tax_rate_id = ?, hsn_code = ?, reorder_level_base = ?
       WHERE id = ?`
    ).bind(
      body.name,
      body.genericName,
      body.manufacturer,
      body.packSize,
      body.unitLabel,
      body.schedule,
      body.taxRateId,
      body.hsnCode,
      body.reorderLevelBase,
      id
    ),
  ];
  if (hasBarcodeUpdate) {
    statements.push(
      c.env.DB.prepare("DELETE FROM product_barcodes WHERE product_id = ?").bind(id)
    );
    for (const [index, barcode] of body.barcodes.entries()) {
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO product_barcodes (product_id, barcode, is_primary) VALUES (?, ?, ?)"
        ).bind(id, barcode, index === 0 ? 1 : 0)
      );
    }
  }
  await c.env.DB.batch(statements);
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, entity_id) VALUES (?, 'product.updated', 'products', ?)"
  )
    .bind(actor(c).id, String(id))
    .run();
  return c.json({ ok: true });
});

/* --------------------------------------------------------------- suppliers */

masterRoutes.get("/suppliers", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT * FROM suppliers WHERE is_active = 1 ORDER BY name COLLATE NOCASE"
  ).all();
  return c.json({ suppliers: result.results });
});

masterRoutes.post("/suppliers", guard("masters"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const name = asString(raw.name, "Supplier name", { max: 160 });
  const phone = optionalString(raw.phone, "Phone", 40);
  const gstin = optionalString(raw.gstin, "GSTIN", 30);
  const address = optionalString(raw.address, "Address", 300);
  const created = await c.env.DB.prepare(
    "INSERT INTO suppliers (name, phone, gstin, address) VALUES (?, ?, ?, ?) RETURNING id"
  )
    .bind(name, phone, gstin, address)
    .first<{ id: number }>();
  return c.json({ id: created?.id }, 201);
});

masterRoutes.patch("/suppliers/:id", guard("masters"), async (c) => {
  const id = asInt(c.req.param("id"), "Supplier id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c);
  const name = asString(raw.name, "Supplier name", { max: 160 });
  await c.env.DB.prepare(
    "UPDATE suppliers SET name = ?, phone = ?, gstin = ?, address = ? WHERE id = ?"
  )
    .bind(
      name,
      optionalString(raw.phone, "Phone", 40),
      optionalString(raw.gstin, "GSTIN", 30),
      optionalString(raw.address, "Address", 300),
      id
    )
    .run();
  return c.json({ ok: true });
});

/* --------------------------------------------------------------- customers */

masterRoutes.get("/customers", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT * FROM customers WHERE is_active = 1 ORDER BY name COLLATE NOCASE LIMIT 500"
  ).all();
  return c.json({ customers: result.results });
});

masterRoutes.post("/customers", guard("masters"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const name = asString(raw.name, "Customer name", { max: 160 });
  const phone = optionalString(raw.phone, "Phone", 40);
  const address = optionalString(raw.address, "Address", 300);
  const credit = asMoney(raw.creditLimitPaise ?? 0, "Credit limit");
  try {
    const created = await c.env.DB.prepare(
      `INSERT INTO customers (name, phone, address, credit_limit_paise)
       VALUES (?, ?, ?, ?) RETURNING *`
    )
      .bind(name, phone, address, credit)
      .first<Record<string, unknown> & { id: number }>();
    return c.json({ id: created?.id, customer: created }, 201);
  } catch (error) {
    if (isUniqueViolation(error)) bad("A customer with this phone already exists", 409);
    throw error;
  }
});

masterRoutes.patch("/customers/:id", guard("masters"), async (c) => {
  const id = asInt(c.req.param("id"), "Customer id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c);
  const name = asString(raw.name, "Customer name", { max: 160 });
  try {
    await c.env.DB.prepare(
      "UPDATE customers SET name = ?, phone = ?, address = ?, credit_limit_paise = ? WHERE id = ?"
    )
      .bind(
        name,
        optionalString(raw.phone, "Phone", 40),
        optionalString(raw.address, "Address", 300),
        asMoney(raw.creditLimitPaise ?? 0, "Credit limit"),
        id
      )
      .run();
    return c.json({ ok: true });
  } catch (error) {
    if (isUniqueViolation(error)) bad("A customer with this phone already exists", 409);
    throw error;
  }
});

/* ----------------------------------------------------------------- doctors */

masterRoutes.get("/doctors", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT * FROM doctors WHERE is_active = 1 ORDER BY name COLLATE NOCASE LIMIT 500"
  ).all();
  return c.json({ doctors: result.results });
});

masterRoutes.post("/doctors", guard("masters"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const created = await c.env.DB.prepare(
    "INSERT INTO doctors (name, registration_no, phone) VALUES (?, ?, ?) RETURNING id"
  )
    .bind(
      asString(raw.name, "Doctor name", { max: 160 }),
      optionalString(raw.registrationNo, "Registration number", 60),
      optionalString(raw.phone, "Phone", 40)
    )
    .first<{ id: number }>();
  return c.json({ id: created?.id }, 201);
});

masterRoutes.patch("/doctors/:id", guard("masters"), async (c) => {
  const id = asInt(c.req.param("id"), "Doctor id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c);
  await c.env.DB.prepare(
    "UPDATE doctors SET name = ?, registration_no = ?, phone = ? WHERE id = ?"
  )
    .bind(
      asString(raw.name, "Doctor name", { max: 160 }),
      optionalString(raw.registrationNo, "Registration number", 60),
      optionalString(raw.phone, "Phone", 40),
      id
    )
    .run();
  return c.json({ ok: true });
});

/* ------------------------------------------------- archived master records */

const MASTER_TABLES: Record<MasterKind, string> = {
  product: "products",
  supplier: "suppliers",
  customer: "customers",
  doctor: "doctors",
};

function parseMasterKind(value: string): MasterKind {
  if (!MASTER_KINDS.includes(value as MasterKind)) bad("Unknown record type", 404);
  return value as MasterKind;
}

async function masterUsage(
  db: D1Database,
  kind: MasterKind,
  id: number
): Promise<{ used: boolean; stockOnHand: number }> {
  const counts = await Promise.all([
    kind === "product"
      ? db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM sale_items WHERE product_id = ?) +
               (SELECT COUNT(*) FROM purchase_items WHERE product_id = ?) +
               (SELECT COUNT(*) FROM batches WHERE product_id = ?) +
               (SELECT COUNT(*) FROM stock_movements WHERE product_id = ?) AS used`
          )
          .bind(id, id, id, id)
          .first<{ used: number }>()
      : null,
    kind === "supplier"
      ? db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM purchases WHERE supplier_id = ?) +
               (SELECT COUNT(*) FROM batches WHERE supplier_id = ?) AS used`
          )
          .bind(id, id)
          .first<{ used: number }>()
      : null,
    kind === "customer"
      ? db
          .prepare("SELECT COUNT(*) AS used FROM sales WHERE customer_id = ?")
          .bind(id)
          .first<{ used: number }>()
      : null,
    kind === "doctor"
      ? db
          .prepare("SELECT COUNT(*) AS used FROM sales WHERE doctor_id = ?")
          .bind(id)
          .first<{ used: number }>()
      : null,
  ]);
  const stock =
    kind === "product"
      ? await db
          .prepare(
            "SELECT COALESCE(SUM(qty_on_hand_base), 0) AS qty FROM batches WHERE product_id = ?"
          )
          .bind(id)
          .first<{ qty: number }>()
      : null;
  return {
    used: counts.some((row) => (row?.used ?? 0) > 0),
    stockOnHand: Number(stock?.qty ?? 0),
  };
}

masterRoutes.get("/masters/archived", guard("masters"), async (c) => {
  const [products, suppliers, customers, doctors] = await Promise.all([
    c.env.DB.prepare(
      "SELECT id, name, generic_name, manufacturer, pack_size, unit_label FROM products WHERE is_active = 0 ORDER BY name COLLATE NOCASE"
    ).all(),
    c.env.DB.prepare(
      "SELECT * FROM suppliers WHERE is_active = 0 ORDER BY name COLLATE NOCASE"
    ).all(),
    c.env.DB.prepare(
      "SELECT * FROM customers WHERE is_active = 0 ORDER BY name COLLATE NOCASE"
    ).all(),
    c.env.DB.prepare(
      "SELECT * FROM doctors WHERE is_active = 0 ORDER BY name COLLATE NOCASE"
    ).all(),
  ]);
  return c.json({
    products: products.results,
    suppliers: suppliers.results,
    customers: customers.results,
    doctors: doctors.results,
  });
});

masterRoutes.post("/masters/:kind/:id/restore", guard("masters"), async (c) => {
  const kind = parseMasterKind(c.req.param("kind") ?? "");
  const id = asInt(c.req.param("id"), "Record id", { min: 1 });
  const table = MASTER_TABLES[kind];
  const result = await c.env.DB.prepare(
    `UPDATE ${table} SET is_active = 1 WHERE id = ? AND is_active = 0`
  )
    .bind(id)
    .run();
  if (!result.meta.changes) bad("Archived record not found", 404);
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?, 'master.restored', ?, ?, ?)"
  )
    .bind(actor(c).id, table, String(id), kind)
    .run();
  return c.json({ ok: true, action: "restored" });
});

masterRoutes.delete("/masters/:kind/:id", guard("masters"), async (c) => {
  const kind = parseMasterKind(c.req.param("kind") ?? "");
  const id = asInt(c.req.param("id"), "Record id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c).catch(
    () => ({}) as Record<string, unknown>
  );
  const table = MASTER_TABLES[kind];
  const existing = await c.env.DB.prepare(`SELECT id FROM ${table} WHERE id = ?`)
    .bind(id)
    .first<{ id: number }>();
  if (!existing) bad("Record not found", 404);

  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "master.remove",
    allowPasscode: true,
    requireReason: true,
    entity: table,
    entityId: id,
  });

  const usage = await masterUsage(c.env.DB, kind, id);
  const decision = decideMasterAction({
    kind,
    used: usage.used,
    stockOnHand: usage.stockOnHand,
  });
  if (decision.action === "blocked") bad(decision.reason ?? "This record cannot be removed", 409);

  if (decision.action === "delete") {
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
  } else {
    await c.env.DB.prepare(`UPDATE ${table} SET is_active = 0 WHERE id = ?`)
      .bind(id)
      .run();
  }

  await audit(
    c,
    decision.action === "delete" ? "master.deleted" : "master.archived",
    table,
    id,
    confirmationAudit(confirmation, { kind })
  );
  return c.json({ ok: true, action: decision.action });
});

/* ---------------------------------------------------------------- settings */

const SETTING_KEYS = new Set([
  "shop_name",
  "shop_address",
  "shop_phone",
  "shop_gstin",
  "shop_drug_license",
  "receipt_footer",
  "max_roundoff_paise",
]);

masterRoutes.get("/settings", async (c) => {
  return c.json({ settings: await getSettings(c.env.DB) });
});

masterRoutes.get("/confirm/status", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'manager_passcode_hash'"
  ).first<{ value: string }>();
  return c.json({ passcodeSet: Boolean(row?.value) });
});

masterRoutes.put("/settings/passcode", guard("settings"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "settings.passcode",
    allowPasscode: false,
    entity: "settings",
    entityId: "manager_passcode",
  });
  const enabled = raw.enabled !== false;

  if (!enabled) {
    await c.env.DB.prepare("DELETE FROM settings WHERE key = 'manager_passcode_hash'").run();
    await audit(
      c,
      "settings.passcode_disabled",
      "settings",
      "manager_passcode",
      confirmationAudit(confirmation)
    );
    return c.json({ passcodeSet: false });
  }

  const passcode = asString(raw.passcode, "Passcode", { max: 8 });
  if (!/^\d{4,8}$/.test(passcode)) bad("Passcode must be 4 to 8 digits");
  const hash = await hashPin(passcode, configuredIterations(c.env));
  await c.env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES ('manager_passcode_hash', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
  )
    .bind(hash)
    .run();
  await audit(
    c,
    "settings.passcode_changed",
    "settings",
    "manager_passcode",
    confirmationAudit(confirmation)
  );
  return c.json({ passcodeSet: true });
});

masterRoutes.put("/settings", guard("settings"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "settings.update",
    allowPasscode: false,
    entity: "settings",
  });
  const entries = Object.entries(raw).filter(([key]) => SETTING_KEYS.has(key));
  if (entries.length === 0) bad("No valid settings supplied");
  await c.env.DB.batch(
    entries.map(([key, value]) =>
      c.env.DB.prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
      ).bind(key, String(value ?? "").slice(0, 500))
    )
  );
  await audit(
    c,
    "settings.updated",
    "settings",
    undefined,
    confirmationAudit(confirmation, { keys: entries.map(([key]) => key) })
  );
  return c.json({ settings: await getSettings(c.env.DB) });
});

/* ------------------------------------------------------------------- users */

type UserListRow = {
  id: number;
  email: string;
  name: string;
  role: Role;
  is_active: number;
  created_at: string;
};

masterRoutes.get("/users", guard("users"), async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT id, email, name, role, is_active, created_at FROM users ORDER BY id"
  ).all<UserListRow>();
  return c.json({ users: result.results });
});

masterRoutes.post("/users", guard("users"), async (c) => {
  const raw = await readJson<Record<string, unknown>>(c);
  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "user.create",
    allowPasscode: false,
    entity: "users",
  });
  const email = asString(raw.email, "Email", { max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad("Enter a valid email address");
  const name = asString(raw.name, "Name", { max: 120 });
  const role = asString(raw.role, "Role", { max: 20 }) as Role;
  if (!ROLES.includes(role)) bad("Role must be admin, pharmacist or cashier");
  const password = asString(raw.password, "Password", { max: 200 });
  if (password.length < 8) bad("Password must be at least 8 characters");
  const hash = await hashPassword(password, configuredIterations(c.env));
  try {
    const created = await c.env.DB.prepare(
      "INSERT INTO users (email, name, role, password_hash) VALUES (?, ?, ?, ?) RETURNING id"
    )
      .bind(email, name, role, hash)
      .first<{ id: number }>();
    await audit(
      c,
      "user.created",
      "users",
      created?.id,
      confirmationAudit(confirmation, { role })
    );
    return c.json({ id: created?.id }, 201);
  } catch (error) {
    if (isUniqueViolation(error)) bad("A user with this email already exists", 409);
    throw error;
  }
});

masterRoutes.patch("/users/:id", guard("users"), async (c) => {
  const id = asInt(c.req.param("id"), "User id", { min: 1 });
  const raw = await readJson<Record<string, unknown>>(c);
  const confirmation = await verifyActionConfirmation(c, raw, {
    action: "user.update",
    allowPasscode: false,
    entity: "users",
    entityId: id,
  });
  const target = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?")
    .bind(id)
    .first<UserListRow>();
  if (!target) bad("User not found", 404);

  const role = raw.role === undefined ? target.role : (asString(raw.role, "Role", { max: 20 }) as Role);
  if (!ROLES.includes(role)) bad("Role must be admin, pharmacist or cashier");
  const isActive =
    raw.isActive === undefined ? target.is_active === 1 : raw.isActive !== false;

  if (target.role === "admin" && (role !== "admin" || !isActive)) {
    const admins = await c.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1"
    ).first<{ count: number }>();
    if ((admins?.count ?? 0) <= 1) bad("The pharmacy must keep at least one active admin", 409);
  }
  if (target.id === actor(c).id && !isActive) bad("You cannot deactivate your own account", 409);

  const statements = [
    c.env.DB.prepare("UPDATE users SET role = ?, is_active = ? WHERE id = ?").bind(
      role,
      isActive ? 1 : 0,
      id
    ),
  ];
  if (typeof raw.password === "string" && raw.password.length > 0) {
    const password = asString(raw.password, "Password", { max: 200 });
    if (password.length < 8) bad("Password must be at least 8 characters");
    statements.push(
      c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(
        await hashPassword(password, configuredIterations(c.env)),
        id
      )
    );
  }
  await c.env.DB.batch(statements);
  await audit(
    c,
    "user.updated",
    "users",
    id,
    confirmationAudit(confirmation, { role, isActive })
  );
  return c.json({ ok: true });
});

/* ---------------------------------------------------------------- catalogue */

masterRoutes.get("/catalogue", async (c) => {
  const today = todayInShop();
  const [products, barcodes, taxRates, suppliers, customers, doctors, settings] =
    await Promise.all([
      c.env.DB.prepare(
        `SELECT p.id, p.name, p.generic_name, p.manufacturer, p.pack_size, p.unit_label,
                p.schedule, p.tax_rate_id, p.hsn_code, p.reorder_level_base,
                COALESCE(t.rate_bps, 0) AS rate_bps, t.name AS tax_name,
                COALESCE((SELECT SUM(b.qty_on_hand_base) FROM batches b
                          WHERE b.product_id = p.id AND b.expiry >= ?), 0) AS sellable_base
         FROM products p LEFT JOIN tax_rates t ON t.id = p.tax_rate_id
         WHERE p.is_active = 1 ORDER BY p.name COLLATE NOCASE`
      )
        .bind(today)
        .all<ProductRow>(),
      c.env.DB.prepare("SELECT product_id, barcode FROM product_barcodes").all<{
        product_id: number;
        barcode: string;
      }>(),
      c.env.DB.prepare("SELECT id, name, rate_bps, is_default FROM tax_rates").all(),
      c.env.DB.prepare("SELECT * FROM suppliers WHERE is_active = 1 ORDER BY name").all(),
      c.env.DB.prepare(
        "SELECT * FROM customers WHERE is_active = 1 ORDER BY name LIMIT 500"
      ).all(),
      c.env.DB.prepare(
        "SELECT * FROM doctors WHERE is_active = 1 ORDER BY name LIMIT 500"
      ).all(),
      getSettings(c.env.DB),
    ]);

  const barcodeMap = new Map<number, string[]>();
  for (const row of barcodes.results) {
    const list = barcodeMap.get(row.product_id) ?? [];
    list.push(row.barcode);
    barcodeMap.set(row.product_id, list);
  }

  return c.json({
    products: products.results.map((row) => ({
      ...row,
      barcodes: barcodeMap.get(row.id) ?? [],
    })),
    taxRates: taxRates.results,
    suppliers: suppliers.results,
    customers: customers.results,
    doctors: doctors.results,
    settings,
    cachedAt: new Date().toISOString(),
  });
});
