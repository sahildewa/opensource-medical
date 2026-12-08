# Pharmacy (medical store) management app — specification

> This file is the reconstructed target specification. The original claude.ai artifact linked in the build kit is private, so the rules below are derived from the pasted kit. Where the kit was silent, the choice is recorded in `docs/DECISIONS.md`.

## 1. Purpose

A single-store pharmacy app that runs on a local PC and can later deploy to Cloudflare's free plan. The two daily jobs must be safe and fast:

1. **Receive stock** in batches (batch number, expiry, MRP, purchase rate) with barcode scanning.
2. **Sell stock** with first-expiry-first-out allocation, automatic stock reduction, and a printable bill.

Everything else (reports, dashboards, returns) supports those two jobs.

## 2. Users and roles

| Role | Dashboard | Bill / POS | Purchases | Stock & reports | Master data | Users & settings |
| --- | --- | --- | --- | --- | --- | --- |
| Admin | yes | yes | yes | yes | yes | yes |
| Pharmacist | yes | yes | yes | yes | yes | no |
| Cashier | yes | yes | no | no | no | no |

- First run is protected by `POST /api/setup` with `SETUP_TOKEN` from the environment. Setup creates exactly one admin and is rejected once any user exists.
- Sessions are server-side, stored in D1, sent as an `HttpOnly`, `SameSite=Lax` cookie; `Secure` on HTTPS.
- Every mutating authenticated request requires the per-session CSRF token in `X-CSRF-Token`.
- Passwords use PBKDF2-SHA256 with an iteration count from `PBKDF2_ITERATIONS`.
- Failed logins are throttled per IP by the `AuthGuardDO` Durable Object: 8 failures in 15 minutes locks the IP for 15 minutes.
- Auth events are written to `login_events` and `audit_log`.

## 3. Stock model

- A **product** is a medicine with a pack size (e.g. 10 tablets) and a base unit (tablet/capsule/ml/bottle).
- Stock exists only as **batches**. Each batch has `(product_id, batch_no, expiry)` unique, `qty_on_hand_base >= 0`, MRP per pack and purchase rate per pack.
- `qty_on_hand_base` is always in base units. Packs and loose units are presentation only.
- Expiry is stored as the **last day of the expiry month** (`2027-08` → `2027-08-31`). A batch is sellable while `expiry >= today`; expired batches may still be displayed but never sold.
- Every quantity change writes a **stock movement** (purchase, sale, return, adjustment, opening) with `qty_base` signed.
- A database `CHECK` prevents negative stock. A trigger aborts any reduction of an expired batch (`EXPIRED_BATCH`).

## 4. FEFO allocation

- Sellable lots are ordered by `expiry ASC, batch_id ASC`.
- A sale line is split across as many batches as needed to satisfy the quantity.
- Expired lots are excluded.
- If the sellable quantity is insufficient, checkout is rejected with the available quantity; nothing is written.
- The server recalculates allocation at checkout; the client preview is informational only.

## 5. Purchases

- A purchase has a supplier, optional invoice number/date, and 1–25 lines.
- Each line: product, batch number, expiry, quantity in base units, free quantity, MRP per pack, purchase rate per pack.
- Posting a purchase, creating/topping up each batch, writing each movement and each purchase item happens in **one `db.batch`** (atomic).
- Receiving the same medicine twice with different batch/expiry creates two batch rows.
- Receiving an already-expired batch is rejected.
- A unique idempotency key makes retries safe.

## 6. Billing

- A bill is built from products and base quantities; the server performs FEFO allocation and pricing.
- Pricing: line gross = `round(MRP_per_pack × qty_base / pack_size)`. MRP is GST-inclusive; tax is split out with `round(gross × 10000 / (10000 + rate_bps))`.
- One `db.batch` writes: the sale, the counter increment, batch reductions, sale items, stock movements, schedule register rows, payment and idempotency key. Any constraint failure rolls back the whole bill.
- A duplicate idempotency key returns the original bill instead of charging twice.
- Two simultaneous sales of the last unit: D1 serialises writes and the non-negative `CHECK` (plus the conditional allocation) makes exactly one succeed; the other receives `409` and nothing is charged.
- Payment methods: cash, UPI, card, credit. Partial payments set `payment_status = partial` and require a customer; a credit bill has no payment row.
- Bill numbers come from a `counters` row and are unique.

## 7. Schedule drugs

- Schedule values: `NONE`, `H`, `H1`, `X`.
- Schedule H requires a doctor or prescription number.
- Schedule H1 and X require patient name, prescriber name and prescriber registration number.
- Each H1/X sale line writes a row to `schedule_register_entries` with a register number.
- Schedule details are printed on the bill.

## 8. Returns and cancellation

- A return selects sale items and quantities not already returned; it restores **the same batch**, writes a return movement, records the refund amount and increases `returned_qty_base`.
- A `CHECK (returned_qty_base <= qty_base)` prevents over-return.
- Cancelling a completed bill restores every non-returned unit to its original batch and writes movements.
- `/api/reports/reconciliation` compares each batch quantity with the sum of its ledger movements; any mismatch is reported.

## 9. Master data

Products (barcodes, generic name, manufacturer, pack size, unit, schedule, tax rate, HSN, reorder level), suppliers, customers (credit limit), doctors (registration number), tax rates and shop settings.

## 10. Scanning

- Keyboard-wedge scanners work by typing into focused search inputs and pressing Enter.
- GS1 element strings parse GTIN (01), expiry (17/15), batch (10) and quantity (30), including parenthesised human-readable forms and FNC1 separators.
- Unknown barcodes offer quick product creation.
- A camera scanner is offered when the browser exposes `BarcodeDetector`; otherwise the UI explains that a USB/Bluetooth scanner works.

## 11. Screens

Login/setup; dashboard with a few numbers and alerts; POS billing with FEFO split, hold/resume and receipt printing (80 mm and A4); purchases with manual grid and scanning; stock by batch with expiry colours; products/suppliers/customers/doctors; sales history with returns/cancellation; settings/users.

## 12. Cloudflare constraints

- Free-plan Workers have a tight per-request CPU budget (10 ms). Password hashing is the known risk; it is measured, not assumed, and the result is recorded in `docs/DECISIONS.md`.
- D1 supports prepared statements and atomic `batch`, but not interactive transactions; all multi-write flows use one batch.
- The Durable Object is SQLite-backed and declared with a `new_sqlite_classes` migration.
- SPA assets are served with `not_found_handling: single-page-application`.
- A daily cron records alert counts.

## 13. Testing and quality gates

- Unit tests: money/tax, expiry month-end parsing, GS1, pack/loose units, FEFO, auth hashing and the permission matrix.
- Every session ends with typecheck, lint, tests and build green; the dev server must start.
- Manual checks are listed in `docs/MANUAL_TEST.md`.

## 14. Non-goals (backlog)

Purchase returns to suppliers, recalls, stock counts, reorder suggestions, GST reports, X/NDPS registers, day closing, labels, TOTP 2FA, realtime, R2 photos, OCR and an offline queue.
