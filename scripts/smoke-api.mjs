#!/usr/bin/env node
/**
 * End-to-end smoke test against the local dev server.
 * Prerequisite: npm run dev (Vite + local D1 + Durable Objects).
 *
 * It logs in as the demo admin, checks FEFO expiry exclusion, fires two
 * concurrent sales for the entire sellable stock of one product, asserts that
 * exactly one succeeds, verifies idempotent replay, cancels the winner to
 * restore stock, then posts a purchase into a new batch.
 *
 * Exit code 0 means every assertion passed.
 */
import { strict as assert } from "node:assert";

const base = (process.env.BASE_URL || "http://localhost:5173").replace(/\/$/, "");
const ADMIN_PASSWORD = "Pharmacy@123";
let cookie = "";
let csrf = "";

function extractCookie(response) {
  const values =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : (response.headers.get("set-cookie") ?? "").split(/,(?=[^;]+=)/);
  const session = values.find((value) => value.startsWith("pharm_sid="));
  return session ? session.split(";")[0] : "";
}

async function request(path, options = {}) {
  const method = options.method ?? "GET";
  const headers = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;
  if (method !== "GET" && csrf) headers["X-CSRF-Token"] = csrf;
  Object.assign(headers, options.headers ?? {});

  const response = await fetch(`${base}/api${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  const newCookie = extractCookie(response);
  if (newCookie) cookie = newCookie;
  return { status: response.status, data };
}

function log(step, message) {
  console.log(`✓ ${step}: ${message}`);
}

const today = new Date();
const expiry = `${today.getFullYear() + 2}-12`;
let saleId = null;

try {
  const health = await request("/health");
  assert.equal(health.status, 200, `health returned ${health.status}`);
  assert.equal(health.data.ok, true);
  log("health", "API is up");

  const login = await request("/auth/login", {
    method: "POST",
    body: { email: "admin@medistore.local", password: "Pharmacy@123" },
  });
  assert.equal(login.status, 200, `login failed: ${JSON.stringify(login.data)}`);
  assert.ok(login.data.csrfToken, "login did not return a CSRF token");
  assert.ok(cookie, "login did not set a session cookie");
  csrf = login.data.csrfToken;
  log("auth", `signed in as ${login.data.user.email}`);

  const me = await request("/auth/me");
  assert.equal(me.status, 200);
  assert.equal(me.data.user.role, "admin");
  log("session", "cookie session accepted");

  const dashboard = await request("/dashboard");
  assert.equal(dashboard.status, 200);
  log("dashboard", `${dashboard.data.bills} bill(s) today`);

  const preview = await request("/sales/preview", {
    method: "POST",
    body: { items: [{ productId: 1, qtyBase: 6 }] },
  });
  assert.equal(preview.status, 200, `preview failed: ${JSON.stringify(preview.data)}`);
  const pcmLine = preview.data.lines[0];
  assert.ok(pcmLine, "preview has no line");
  assert.ok(
    pcmLine.allocations.every((part) => part.batchId !== 1),
    "FEFO allocated the expired seed batch (batch 1)"
  );
  log("FEFO", "expired seed batch excluded from allocation");

  const stock = await request("/stock");
  assert.equal(stock.status, 200);
  const cetirizine = stock.data.batches.filter((batch) => batch.product_id === 4);
  const total = cetirizine.reduce((sum, batch) => sum + batch.qty_on_hand_base, 0);
  assert.ok(total > 0, "Cetirizine has no sellable stock to run the concurrency test");

  const body = { items: [{ productId: 4, qtyBase: total }], paymentMethod: "cash" };
  const keyA = crypto.randomUUID();
  const keyB = crypto.randomUUID();
  const [first, second] = await Promise.all([
    request("/sales", {
      method: "POST",
      body,
      headers: { "idempotency-key": keyA },
    }),
    request("/sales", {
      method: "POST",
      body,
      headers: { "idempotency-key": keyB },
    }),
  ]);
  const successes = [first, second].filter((result) => result.status === 201);
  const conflicts = [first, second].filter((result) => result.status === 409);
  assert.equal(
    successes.length,
    1,
    `expected exactly one concurrent sale to succeed; got ${successes.length} (${first.status}, ${second.status})`
  );
  assert.equal(conflicts.length, 1, "expected exactly one concurrent sale to fail");
  saleId = successes[0].data.sale.id;
  log("concurrency", "two last-unit sales -> exactly one succeeds (409 for the other)");

  const replay = await request("/sales", {
    method: "POST",
    body,
    headers: { "idempotency-key": keyA },
  });
  assert.equal(replay.status, 200, `idempotent replay returned ${replay.status}`);
  assert.equal(replay.data.sale.id, saleId, "replay returned a different bill");
  assert.equal(replay.data.idempotent, true);
  log("idempotency", "same idempotency key returned the original bill");

  const afterSale = await request("/stock");
  const afterTotal = afterSale.data.batches
    .filter((batch) => batch.product_id === 4)
    .reduce((sum, batch) => sum + batch.qty_on_hand_base, 0);
  assert.equal(afterTotal, 0, `stock after the last-unit sale should be 0, got ${afterTotal}`);
  log("stock", "last unit removed atomically");

  const saleLine = replay.data.items[0];
  assert.ok(saleLine?.id, "sale has no line to return");
  const returnRes = await request(`/sales/${saleId}/return`, {
    method: "POST",
    body: { items: [{ saleItemId: saleLine.id, qtyBase: 1 }], reason: "smoke return" },
  });
  assert.equal(returnRes.status, 200, `return failed: ${JSON.stringify(returnRes.data)}`);
  const afterReturn = await request("/stock");
  const returnedBatch = afterReturn.data.batches.find(
    (batch) => batch.batch_id === saleLine.batch_id
  );
  assert.ok(returnedBatch, "return did not restore the original batch");
  assert.equal(returnedBatch.qty_on_hand_base, 1, "return restored the wrong quantity");
  log("return", "1 unit restored to the same batch");

  const cancel = await request(`/sales/${saleId}/cancel`, {
    method: "POST",
    body: { reason: "smoke test cleanup", secret: ADMIN_PASSWORD },
  });
  assert.equal(cancel.status, 200, `cancel failed: ${JSON.stringify(cancel.data)}`);
  const restored = await request("/stock");
  const restoredTotal = restored.data.batches
    .filter((batch) => batch.product_id === 4)
    .reduce((sum, batch) => sum + batch.qty_on_hand_base, 0);
  assert.equal(restoredTotal, total, "cancel did not restore the original batch quantity");
  saleId = null;
  log("cancel", "bill cancelled and the same batch quantity restored");

  const reconciliation = await request("/reports/reconciliation");
  assert.equal(reconciliation.status, 200);
  assert.equal(
    reconciliation.data.ok,
    true,
    `ledger mismatch after return/cancel: ${JSON.stringify(reconciliation.data.mismatches)}`
  );
  log("reconciliation", "every batch quantity matches the stock ledger");

  const batchNo = `SMOKE-${Date.now()}`;
  const purchase = await request("/purchases", {
    method: "POST",
    body: {
      supplierId: 1,
      invoiceNo: "SMOKE-TEST",
      invoiceDate: today.toISOString().slice(0, 10),
      items: [
        {
          productId: 8,
          batchNo,
          expiry,
          qtyBase: 15,
          freeQtyBase: 0,
          mrpPaisePerPack: 2800,
          purchaseRatePaisePerPack: 2000,
        },
      ],
    },
    headers: { "idempotency-key": crypto.randomUUID() },
  });
  assert.equal(purchase.status, 201, `purchase failed: ${JSON.stringify(purchase.data)}`);
  const purchasedBatch = await request("/stock");
  const posted = purchasedBatch.data.batches.find((batch) => batch.batch_no === batchNo);
  assert.ok(posted, "new purchase batch is missing from stock");
  assert.equal(posted.qty_on_hand_base, 15);
  log("purchase", `batch ${batchNo} created with 15 base units`);

  const supplierReturn = await request("/supplier-returns", {
    method: "POST",
    body: {
      batchId: posted.batch_id,
      qtyBase: 5,
      supplierId: 1,
      returnReason: "Damaged",
      note: "smoke",
      secret: ADMIN_PASSWORD,
      reason: "smoke supplier return",
    },
  });
  assert.equal(
    supplierReturn.status,
    201,
    `supplier return failed: ${JSON.stringify(supplierReturn.data)}`
  );
  const afterSupplierReturn = await request("/stock");
  const returnedRow = afterSupplierReturn.data.batches.find(
    (batch) => batch.batch_id === posted.batch_id
  );
  assert.equal(returnedRow.qty_on_hand_base, 10, "supplier return reduced the wrong amount");
  const noteNo = supplierReturn.data.return.note_no;
  assert.ok(noteNo?.startsWith("DN-"), "debit note has no number");
  log("supplier return", `${noteNo} reduced the same batch from 15 to 10`);

  const credit = await request(`/supplier-returns/${supplierReturn.data.return.id}/credit`, {
    method: "PATCH",
    body: { creditAmountPaise: 100000 },
  });
  assert.equal(credit.status, 200, `credit failed: ${JSON.stringify(credit.data)}`);
  assert.equal(credit.data.return.status, "credit_received");
  log("debit note", "credit received recorded against the supplier balance");

  const expired = afterSupplierReturn.data.batches.find(
    (batch) => batch.expiry < today.toISOString().slice(0, 10) && batch.qty_on_hand_base > 0
  );
  if (expired) {
    const writeoff = await request("/writeoffs", {
      method: "POST",
      body: {
        batchId: expired.batch_id,
        qtyBase: 1,
        stockReason: "Expired",
        note: "smoke",
        secret: ADMIN_PASSWORD,
        reason: "smoke write-off",
      },
    });
    assert.equal(writeoff.status, 201, `write-off failed: ${JSON.stringify(writeoff.data)}`);
    const afterWriteoff = await request("/stock");
    const expiredRow = afterWriteoff.data.batches.find(
      (batch) => batch.batch_id === expired.batch_id
    );
    assert.equal(
      expiredRow.qty_on_hand_base,
      expired.qty_on_hand_base - 1,
      "write-off did not reduce the expired batch"
    );
    log("write-off", "expired stock reduced with a ledger entry");
  }

  const customers = await request("/customers");
  let customer = customers.data.customers.find((entry) => entry.phone);
  if (!customer) {
    const created = await request("/customers", {
      method: "POST",
      body: { name: "Smoke Delivery", phone: `9${Date.now().toString().slice(-9)}` },
    });
    assert.equal(created.status, 201, `customer create failed: ${JSON.stringify(created.data)}`);
    customer = created.data.customer;
  }
  const deliveryPreview = await request("/sales/preview", {
    method: "POST",
    body: { items: [{ productId: 8, qtyBase: 1 }] },
  });
  const delivery = await request("/sales", {
    method: "POST",
    body: {
      items: [{ productId: 8, qtyBase: 1 }],
      customerId: customer.id,
      saleType: "home_delivery",
      deliveryAddress: "12 Smoke Road",
      deliveryChargePaise: 5900,
      paymentMethod: "cash",
    },
    headers: { "idempotency-key": crypto.randomUUID() },
  });
  assert.equal(delivery.status, 201, `delivery sale failed: ${JSON.stringify(delivery.data)}`);
  assert.equal(delivery.data.sale.sale_type, "home_delivery");
  assert.equal(delivery.data.sale.delivery_charge_paise, 5900);
  assert.equal(
    delivery.data.sale.total_paise,
    deliveryPreview.data.totalPaise + 5900,
    "delivery charge was not added to the total"
  );
  const deliveryCancel = await request(`/sales/${delivery.data.sale.id}/cancel`, {
    method: "POST",
    body: { reason: "smoke delivery cleanup", secret: ADMIN_PASSWORD },
  });
  assert.equal(deliveryCancel.status, 200, `delivery cancel failed: ${JSON.stringify(deliveryCancel.data)}`);
  assert.equal(deliveryCancel.data.sale.status, "cancelled");
  log("sale type", "home delivery charge and cancellation tested");

  const roundPreview = await request("/sales/preview", {
    method: "POST",
    body: { items: [{ productId: 8, qtyBase: 1 }] },
  });
  const rounded = await request("/sales", {
    method: "POST",
    body: {
      items: [{ productId: 8, qtyBase: 1 }],
      paidPaise: roundPreview.data.totalPaise - 100,
      paymentMethod: "cash",
    },
    headers: { "idempotency-key": crypto.randomUUID() },
  });
  assert.equal(rounded.status, 201, `round-off sale failed: ${JSON.stringify(rounded.data)}`);
  assert.equal(rounded.data.sale.payment_status, "paid");
  assert.equal(rounded.data.sale.discount_paise, 100);
  assert.equal(rounded.data.sale.total_paise, roundPreview.data.totalPaise - 100);
  const roundedCancel = await request(`/sales/${rounded.data.sale.id}/cancel`, {
    method: "POST",
    body: { reason: "smoke round-off cleanup", secret: ADMIN_PASSWORD },
  });
  assert.equal(roundedCancel.status, 200);
  log("round-off", "a 1 rupee shortfall was written off without a customer");

  const finalReconciliation = await request("/reports/reconciliation");
  assert.equal(
    finalReconciliation.data.ok,
    true,
    `ledger mismatch after supplier/write-off tests: ${JSON.stringify(
      finalReconciliation.data.mismatches
    )}`
  );
  log("reconciliation", "ledger still balanced after returns, write-off and cancellation");

  console.log("\nSmoke test passed.");
} catch (error) {
  console.error("\nSmoke test FAILED");
  console.error(error instanceof Error ? error.message : error);
  if (saleId) {
    console.error(`A test sale may still exist (bill id ${saleId}); cancel it from Sales.`);
  }
  process.exitCode = 1;
}
