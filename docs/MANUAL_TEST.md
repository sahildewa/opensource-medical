# Manual test script

Run after `npm run dev` with the demo seed applied. Record pass/fail and the browser used.

The automated `npm run smoke` already covers auth, FEFO expiry exclusion, last-unit concurrency, idempotency, same-batch return, cancellation, reconciliation and purchase posting. This script is for the screens, printing and role-based navigation.

## 1. Auth

- [ ] Open the app signed out → login screen.
- [ ] Wrong password → "Invalid email or password"; 8 failures → lockout message with retry time.
- [ ] Sign in as `admin@medistore.local` / `Pharmacy@123` → dashboard.
- [ ] Sign out and sign in as `cashier@medistore.local` → sidebar shows Dashboard and Billing only.
- [ ] Cashier cannot open Purchases/Stock/Settings by URL hash (sees a permission message).

## 2. Master data (admin or pharmacist)

- [ ] Products → add "Test Syrup 100 ml", pack size 1, unit bottle, GST 12%, reorder 5.
- [ ] Add barcode `8900000000001`. Adding the same barcode to a second product is rejected.
- [ ] Suppliers → add "Test Distributor".
- [ ] Customers → add "Test Customer" with phone and credit limit.
- [ ] Doctors → add "Dr. Test" with registration number.

## 3. Purchase (admin or pharmacist)

- [ ] Purchases → New purchase → supplier, invoice number, date.
- [ ] Add Test Syrup, batch `TB-1`, expiry next year, qty 10, free 0, MRP ₹100, rate ₹70 → post.
- [ ] Repeat with batch `TB-2`, expiry the year after, qty 5.
- [ ] Stock → search Test Syrup → two batch rows exist with quantities 10 and 5.
- [ ] Type an expired date (last month) on a new purchase → rejected.

## 4. Billing (any role)

- [ ] Billing → search Test Syrup → add 3 units; expiry split shows the earlier batch first.
- [ ] Add 8 more units → the line splits across both batches (10 + 1).
- [ ] Apply 100% payment (cash) → Complete sale → receipt appears.
- [ ] Print preview → 80 mm receipt fits; A4 invoice layout available.
- [ ] Stock → Test Syrup now shows 2 units left in the later batch (if FEFO took 10 from TB-1 and 1 from TB-2).
- [ ] Sell the last 2 units → stock zero; selling again shows "Not enough sellable stock".
- [ ] Hold a bill, clear the cart, resume it from Held bills.

## 5. Expiry blocking

- [ ] Stock shows the demo PCM-2401 batch in red as expired (5 units).
- [ ] Billing → add Paracetamol → allocation skips the expired batch and uses the next expiry.
- [ ] Sell the expired batch directly with SQL (`UPDATE batches ...`) → trigger aborts with `EXPIRED_BATCH`.

## 6. Schedule drugs

- [ ] Add Azithromycin (H1) to a bill → patient and prescriber fields appear and are required.
- [ ] Complete the sale → receipt shows prescriber/patient details.
- [ ] Check the H1 register in the database (`SELECT * FROM schedule_register_entries`) → one row per H1 line.

## 7. Idempotency and concurrency

- [ ] Complete a sale, copy its idempotency key from the network tab, replay the same POST → same bill returned, no second stock reduction.
- [ ] With 1 unit left, send two checkout requests in parallel → exactly one succeeds; the other returns 409 and stock stays 0.

## 8. Returns and cancellation

- [ ] Sales → open a completed bill → return 1 unit → same batch quantity increases by 1; refund shown.
- [ ] Return more than sold → rejected.
- [ ] Cancel another bill → all non-returned units restored; status shows cancelled.
- [ ] Settings → reconciliation shows `ok: true` and no mismatches.

## 9. Dashboard and alerts

- [ ] Dashboard shows today's bill count and total, low stock, near expiry, expired and credit due.
- [ ] Alerts list low-stock products and batches expiring within 90 days.
- [ ] Cashier dashboard shows the same read-only numbers.

## 10. Build gates

- [ ] `npm run typecheck` exits 0.
- [ ] `npm run lint` exits 0.
- [ ] `npm test` all pass.
- [ ] `npm run build` exits 0.
- [ ] `npm run wrangler:dry-run` exits 0.
- [ ] `npm run dev` serves the app.
