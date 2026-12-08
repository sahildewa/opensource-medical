# PROGRESS

**Last updated:** 2026-11-26 (session complete)

**Current task:** none — T1–T7 and T9–T14 delivered. T8 is partially delivered (keyboard/GS1/native camera; self-hosted wasm scanner remains backlog).

**Done:**
- T1 Scaffold — Vite + React + Hono + Tailwind + Drizzle + Vitest + Wrangler; dry-run deploy passes.
- T2 Database — all MVP tables, migrations, batch non-negative CHECK, expired-sale trigger, demo seed.
- T3 Pure logic — money/tax, month-end expiry, GS1, units, FEFO; 39 tests.
- T4 Auth — PBKDF2 (25k, measured 4.82 ms median), sessions, setup token, roles, AuthGuardDO throttle, CSRF, audit; 8 tests.
- T5 Design and shell — MASTER.md, calm accent, login/setup, phone tabs + desktop sidebar.
- T6 Master data — products/barcodes/schedule/tax, suppliers, customers, doctors, cached catalogue.
- T7 Purchases — atomic posting, batch upsert, free quantity, scanning prefill, quick-create; smoke-verified.
- T9 Stock — batch rows, expiry chips, low stock, near-expiry/expired filters.
- T10 Billing — search/scan, FEFO split, atomic checkout, idempotency, expiry blocking, schedule/H1 fields; concurrency smoke-verified.
- T11 Receipts & holds — 80 mm + A4 print CSS, hold/resume, cash/UPI/card/credit/partial payments.
- T12 Returns & cancel — same-batch restoration, refund pro-rata, reconciliation report; smoke-verified.
- T13 Dashboard & alerts — today's totals, low stock, expiring, expired, credit due.
- T14 Hardening — README, SPEC, deploy guide, manual test guide, all gates green.

**Next:**
1. T8 remainder: self-host the `barcode-detector` wasm scanner (optional; native `BarcodeDetector` works in current Chrome/Edge).
2. User step: deploy later with `docs/DEPLOY_CLOUDFLARE.md` (agent must not run deploy).
3. Walk through `docs/MANUAL_TEST.md` in the browser and fix any UX gaps.

**How to run (exact):**
```bash
cd pharmacy-app
npm install
npm run db:migrate:local
npm run seed:demo:local
npm run dev
```
Open `http://localhost:5173`.

Demo logins (local seed only):
- `admin@medistore.local` / `Pharmacy@123`
- `pharmacist@medistore.local` / `Pharmacy@123`
- `cashier@medistore.local` / `Pharmacy@123`

**What I can test right now (click-by-click):**
1. Open `http://localhost:5173` → sign in as admin.
2. Dashboard → today's totals, low-stock and expiry watchlists.
3. Billing → search `Paracetamol` → add 6 units → the FEFO split shows the valid batch only (the expired batch is skipped).
4. Billing → add `Cetirizine`, pay, complete → receipt opens; print 80 mm and A4.
5. Purchases → New purchase → choose supplier, medicine, batch, expiry, packs, MRP/rate → Post; the new batch appears in Stock.
6. Stock → filter "Expired" → red expired batch; filter "Near expiry" → amber chips.
7. Sales → open a completed bill → return 1 unit → same batch quantity increases; cancel restores the rest.
8. Settings → staff users, shop details, "Ledger reconciliation" green.
9. Sign in as cashier → only Dashboard, Billing, Sales; purchase/stock/settings links absent and server returns 403.

**Verification actually run:**
- `npm run typecheck` → exit 0.
- `npx eslint .` → exit 0.
- `npx vitest run` → 6 files, 47 tests passed.
- `npm run build` / `npm run verify` → exit 0.
- `npm run wrangler:dry-run` → exit 0; 5 assets, D1 + Durable Object bindings resolved.
- `npm run smoke` → passed 12 checks: auth, session, FEFO expiry exclusion, concurrent last-unit (201/409), idempotent replay, atomic stock removal, same-batch return, cancel restoration, ledger reconciliation, purchase batch creation.
- Expired-batch SQL update → rejected with `EXPIRED_BATCH` (trigger verified).
- PBKDF2 measurement → 4.82 ms median at 25,000 iterations on this PC.

**Known issues:**
- Camera scanning depends on the browser's `BarcodeDetector`; unsupported browsers must use a USB/Bluetooth keyboard-wedge scanner. This is the remaining T8 item.
- Deployment was intentionally not performed. The production D1 `database_id` is still the placeholder and `SETUP_TOKEN` must be set as a Cloudflare secret.
- The seeded demo password is public; change all demo accounts before real use.
- `.dev.vars` holds only the local setup token and is gitignored; it must never be used in production.
- Business dates use IST; the store timezone is not configurable yet.
- The local demo database contains a cancelled smoke-test bill (audit trail); it does not affect stock.
