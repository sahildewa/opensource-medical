# Tasks

Legend: `[ ]` not started, `[~]` in progress, `[x]` done. Each task lists its "done means" gate.

## Day 1 — foundation

- [x] **T1 Scaffold**
  - [x] T1a Project files + toolchain installed (Vite React, Tailwind, Hono, Drizzle, Vitest, wrangler config)
  - [x] T1b `npm run dev` serves a page; `npm test` runs; `npx wrangler deploy --dry-run` passes.
  - Done means: dev page opens, tests run, dry-run deploy passes. (Dry-run verified at T14.)

- [x] **T2 Database**
  - [x] T2a Drizzle schema for all MVP tables incl. `batches` CHECK `qty_on_hand_base >= 0`
  - [x] T2b Generated migration + local apply (`db:migrate:local`)
  - [x] T2c Fictitious demo seed (`seed:demo:local`)
  - Done means: migrate + seed scripts succeed locally. (Observed: 9 products, 10 batches, 3 users.)

- [x] **T3 Pure logic with tests**
  - Money and MRP-inclusive tax; expiry parsing (month end); GS1 parser; packs/loose units; FEFO allocation.
  - Done means: all unit tests pass. (39 logic tests + 8 auth tests = 47 green.)

- [x] **T4 Auth**
  - PBKDF2 hashing with env iterations, sessions, first-run `/setup` with `SETUP_TOKEN`, roles/permission matrix, `AuthGuardDO` login throttling, CSRF, auth audit, tests. Measure hash CPU time and record it in `docs/DECISIONS.md`.
  - Done means: auth tests pass. (8 auth tests; 4.82 ms median at 25k iterations.)

## Day 2 — stock in

- [x] **T5 Design and shell** — MASTER.md design system, login/setup screens, phone bottom tabs + desktop sidebar.
- [x] **T6 Master data** — products (barcodes, pack size, schedule, tax), suppliers, customers, doctors; client catalogue cache.
- [x] **T7 Purchase entry** — manual grid; posting creates/tops up batch rows and ledger movements in one `db.batch`; same medicine twice with different batch/expiry creates two rows. (Smoke test posted a new batch with 15 units.)
- [~] **T8 Scanning** — camera barcode scanner + keyboard-wedge + GS1 parsing into purchase screen; unknown barcode quick-create. Keyboard/GS1/quick-create done; camera uses native `BarcodeDetector` (self-hosted wasm scanner is backlog).
- [x] **T9 Stock screens** — stock by product, one row per batch, expiry colour chips, near-expiry/expired report, low stock.

## Day 3 — selling

- [x] **T10 POS billing** — scan/search, FEFO auto-split, atomic checkout + idempotency, expired block server-side, prescription fields for schedule drugs, H1 register row; last-unit concurrency test. (Smoke: one 201, one 409; replay returned the same bill.)
- [x] **T11 Receipts & holds** — 80 mm receipt and A4 invoice print CSS, hold/resume bill, payments incl. credit dues.
- [x] **T12 Returns & cancel** — sales return and bill cancel restore the SAME batch; ledger reconciliation check. (Smoke: return restored 1 unit to the same batch; cancel restored the rest; reconciliation balanced.)
- [x] **T13 Dashboard + alerts** — few numbers, low stock and near-expiry alerts.
- [x] **T14 Hardening** — all gates green, README, `docs/DEPLOY_CLOUDFLARE.md`, `docs/MANUAL_TEST.md`, PROGRESS updated.

## Backlog (only on request)

Purchase returns to suppliers, recalls, stock counts, reorder suggestions, GST reports, X/NDPS registers, day closing, labels, TOTP 2FA, realtime, R2 photos, OCR, offline queue.
