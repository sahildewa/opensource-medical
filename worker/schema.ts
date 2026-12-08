import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const createdAt = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(createdAt),
});

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", { enum: ["admin", "pharmacist", "cashier"] })
    .notNull()
    .default("cashier"),
  passwordHash: text("password_hash").notNull(),
  isActive: integer("is_active").notNull().default(1),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    csrfToken: text("csrf_token").notNull(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_sessions_user").on(t.userId)]
);

export const loginEvents = sqliteTable(
  "login_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email"),
    ip: text("ip"),
    success: integer("success").notNull(),
    reason: text("reason"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_login_events_created").on(t.createdAt)]
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id"),
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    detail: text("detail"),
    ip: text("ip"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_audit_created").on(t.createdAt)]
);

export const taxRates = sqliteTable("tax_rates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  rateBps: integer("rate_bps").notNull(),
  isDefault: integer("is_default").notNull().default(0),
});

export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    genericName: text("generic_name"),
    manufacturer: text("manufacturer"),
    packSize: integer("pack_size").notNull().default(1),
    unitLabel: text("unit_label").notNull().default("tablet"),
    schedule: text("schedule", { enum: ["NONE", "H", "H1", "X"] })
      .notNull()
      .default("NONE"),
    taxRateId: integer("tax_rate_id").references(() => taxRates.id),
    hsnCode: text("hsn_code"),
    reorderLevelBase: integer("reorder_level_base").notNull().default(0),
    isActive: integer("is_active").notNull().default(1),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [
    check("products_pack_size_positive", sql`${t.packSize} > 0`),
    check("products_reorder_non_negative", sql`${t.reorderLevelBase} >= 0`),
    index("idx_products_name").on(t.name),
  ]
);

export const productBarcodes = sqliteTable(
  "product_barcodes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    barcode: text("barcode").notNull().unique(),
    isPrimary: integer("is_primary").notNull().default(0),
  },
  (t) => [index("idx_barcodes_product").on(t.productId)]
);

export const suppliers = sqliteTable("suppliers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone"),
  gstin: text("gstin"),
  address: text("address"),
  isActive: integer("is_active").notNull().default(1),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").unique(),
  address: text("address"),
  creditLimitPaise: integer("credit_limit_paise").notNull().default(0),
  isActive: integer("is_active").notNull().default(1),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const doctors = sqliteTable("doctors", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  registrationNo: text("registration_no"),
  phone: text("phone"),
  isActive: integer("is_active").notNull().default(1),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const batches = sqliteTable(
  "batches",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    supplierId: integer("supplier_id").references(() => suppliers.id, {
      onDelete: "set null",
    }),
    batchNo: text("batch_no").notNull(),
    expiry: text("expiry").notNull(),
    qtyOnHandBase: integer("qty_on_hand_base").notNull().default(0),
    mrpPaisePerPack: integer("mrp_paise_per_pack").notNull(),
    purchaseRatePaisePerPack: integer("purchase_rate_paise_per_pack")
      .notNull()
      .default(0),
    receivedAt: text("received_at").notNull().default(createdAt),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [
    check("batches_qty_non_negative", sql`${t.qtyOnHandBase} >= 0`),
    check("batches_mrp_non_negative", sql`${t.mrpPaisePerPack} >= 0`),
    uniqueIndex("batches_product_batch_expiry_uq").on(
      t.productId,
      t.batchNo,
      t.expiry
    ),
    index("idx_batches_expiry").on(t.expiry),
    index("idx_batches_product").on(t.productId),
  ]
);

export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "restrict" }),
    qtyBase: integer("qty_base").notNull(),
    kind: text("kind", {
      enum: ["purchase", "sale", "return", "adjustment", "opening"],
    }).notNull(),
    refType: text("ref_type"),
    refId: integer("ref_id"),
    note: text("note"),
    userId: integer("user_id"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [
    check("stock_movements_qty_non_zero", sql`${t.qtyBase} <> 0`),
    index("idx_movements_batch").on(t.batchId),
    index("idx_movements_ref").on(t.refType, t.refId),
  ]
);

export const purchases = sqliteTable(
  "purchases",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    invoiceNo: text("invoice_no"),
    invoiceDate: text("invoice_date").notNull(),
    totalPaise: integer("total_paise").notNull().default(0),
    status: text("status", { enum: ["posted", "cancelled"] })
      .notNull()
      .default("posted"),
    idempotencyKey: text("idempotency_key").unique(),
    userId: integer("user_id"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_purchases_created").on(t.createdAt)]
);

export const purchaseItems = sqliteTable(
  "purchase_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    purchaseId: integer("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "restrict" }),
    batchNo: text("batch_no").notNull(),
    expiry: text("expiry").notNull(),
    qtyBase: integer("qty_base").notNull(),
    freeQtyBase: integer("free_qty_base").notNull().default(0),
    packSize: integer("pack_size").notNull(),
    purchaseRatePaisePerPack: integer("purchase_rate_paise_per_pack")
      .notNull()
      .default(0),
    mrpPaisePerPack: integer("mrp_paise_per_pack").notNull(),
    taxRateBps: integer("tax_rate_bps").notNull().default(0),
    lineTotalPaise: integer("line_total_paise").notNull().default(0),
  },
  (t) => [
    check("purchase_items_qty_positive", sql`${t.qtyBase} > 0`),
    check("purchase_items_free_non_negative", sql`${t.freeQtyBase} >= 0`),
    index("idx_purchase_items_purchase").on(t.purchaseId),
  ]
);

export const sales = sqliteTable(
  "sales",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    billNo: text("bill_no").notNull().unique(),
    customerId: integer("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    doctorId: integer("doctor_id").references(() => doctors.id, {
      onDelete: "set null",
    }),
    patientName: text("patient_name"),
    patientPhone: text("patient_phone"),
    prescriptionNo: text("prescription_no"),
    customerName: text("customer_name"),
    customerPhone: text("customer_phone"),
    doctorName: text("doctor_name"),
    doctorRegNo: text("doctor_reg_no"),
    subtotalPaise: integer("subtotal_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    discountPaise: integer("discount_paise").notNull().default(0),
    totalPaise: integer("total_paise").notNull().default(0),
    saleType: text("sale_type", { enum: ["counter", "online", "home_delivery"] })
      .notNull()
      .default("counter"),
    deliveryAddress: text("delivery_address"),
    deliveryChargePaise: integer("delivery_charge_paise").notNull().default(0),
    paymentStatus: text("payment_status", { enum: ["paid", "partial", "credit"] })
      .notNull()
      .default("paid"),
    status: text("status", { enum: ["completed", "cancelled"] })
      .notNull()
      .default("completed"),
    idempotencyKey: text("idempotency_key").unique(),
    userId: integer("user_id"),
    createdAt: text("created_at").notNull().default(createdAt),
    cancelledAt: text("cancelled_at"),
  },
  (t) => [index("idx_sales_created").on(t.createdAt)]
);

export const saleItems = sqliteTable(
  "sale_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    saleId: integer("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "restrict" }),
    productName: text("product_name").notNull(),
    batchNo: text("batch_no").notNull(),
    expiry: text("expiry").notNull(),
    qtyBase: integer("qty_base").notNull(),
    qtyPacks: integer("qty_packs").notNull().default(0),
    qtyLoose: integer("qty_loose").notNull().default(0),
    packSize: integer("pack_size").notNull().default(1),
    mrpPaisePerPack: integer("mrp_paise_per_pack").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull().default(0),
    taxRateBps: integer("tax_rate_bps").notNull().default(0),
    grossPaise: integer("gross_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    lineTotalPaise: integer("line_total_paise").notNull().default(0),
    returnedQtyBase: integer("returned_qty_base").notNull().default(0),
    schedule: text("schedule").notNull().default("NONE"),
    prescriberName: text("prescriber_name"),
    prescriberRegNo: text("prescriber_reg_no"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [
    check("sale_items_qty_positive", sql`${t.qtyBase} > 0`),
    check("sale_items_returned_non_negative", sql`${t.returnedQtyBase} >= 0`),
    check("sale_items_returned_within_qty", sql`${t.returnedQtyBase} <= ${t.qtyBase}`),
    index("idx_sale_items_sale").on(t.saleId),
  ]
);

export const payments = sqliteTable(
  "payments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    saleId: integer("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    method: text("method", { enum: ["cash", "upi", "card", "credit"] }).notNull(),
    amountPaise: integer("amount_paise").notNull(),
    reference: text("reference"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [check("payments_amount_positive", sql`${t.amountPaise} > 0`)]
);

export const counters = sqliteTable("counters", {
  name: text("name").primaryKey(),
  value: integer("value").notNull().default(0),
});

export const idempotencyKeys = sqliteTable("idempotency_keys", {
  key: text("key").primaryKey(),
  scope: text("scope").notNull(),
  refId: integer("ref_id"),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const scheduleRegisterEntries = sqliteTable(
  "schedule_register_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    saleId: integer("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    saleItemId: integer("sale_item_id").references(() => saleItems.id, {
      onDelete: "cascade",
    }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    schedule: text("schedule").notNull(),
    patientName: text("patient_name"),
    prescriberName: text("prescriber_name"),
    prescriberRegNo: text("prescriber_reg_no"),
    qtyBase: integer("qty_base").notNull(),
    registerNo: text("register_no").notNull(),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_schedule_register_created").on(t.createdAt)]
);

export const heldBills = sqliteTable("held_bills", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  label: text("label").notNull(),
  payload: text("payload").notNull(),
  userId: integer("user_id"),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const supplierReturns = sqliteTable(
  "supplier_returns",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    noteNo: text("note_no").notNull().unique(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "restrict" }),
    qtyBase: integer("qty_base").notNull(),
    reason: text("reason").notNull(),
    note: text("note"),
    status: text("status", { enum: ["sent", "credit_received"] })
      .notNull()
      .default("sent"),
    claimValuePaise: integer("claim_value_paise").notNull().default(0),
    creditAmountPaise: integer("credit_amount_paise"),
    creditReceivedAt: text("credit_received_at"),
    userId: integer("user_id"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_supplier_returns_supplier").on(t.supplierId, t.createdAt)]
);

export const stockWriteoffs = sqliteTable(
  "stock_writeoffs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ref: text("ref").notNull().unique(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "restrict" }),
    qtyBase: integer("qty_base").notNull(),
    reason: text("reason").notNull(),
    note: text("note"),
    userId: integer("user_id"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_stock_writeoffs_batch").on(t.batchId)]
);

export const saleCancellations = sqliteTable("sale_cancellations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  saleId: integer("sale_id")
    .notNull()
    .unique()
    .references(() => sales.id, { onDelete: "restrict" }),
  reason: text("reason").notNull(),
  refundPaise: integer("refund_paise").notNull().default(0),
  dueReversedPaise: integer("due_reversed_paise").notNull().default(0),
  paymentMethods: text("payment_methods"),
  userId: integer("user_id"),
  createdAt: text("created_at").notNull().default(createdAt),
});

export const saleReturns = sqliteTable(
  "sale_returns",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ref: text("ref").notNull().unique(),
    saleId: integer("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    reason: text("reason"),
    totalPaise: integer("total_paise").notNull(),
    userId: integer("user_id"),
    createdAt: text("created_at").notNull().default(createdAt),
  },
  (t) => [index("idx_sale_returns_sale").on(t.saleId)]
);

export const saleReturnItems = sqliteTable(
  "sale_return_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    returnId: integer("return_id")
      .notNull()
      .references(() => saleReturns.id, { onDelete: "cascade" }),
    saleItemId: integer("sale_item_id")
      .notNull()
      .references(() => saleItems.id, { onDelete: "restrict" }),
    qtyBase: integer("qty_base").notNull(),
    refundPaise: integer("refund_paise").notNull(),
  },
  (t) => [check("sale_return_items_qty_positive", sql`${t.qtyBase} > 0`)]
);
