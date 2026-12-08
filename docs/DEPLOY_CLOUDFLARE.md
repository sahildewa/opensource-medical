# Deploying to Cloudflare (your step, later)

The agent never runs these commands for you and never touches your Cloudflare login.

## 1. Log in

```bash
npx wrangler login
```

## 2. Create the production D1 database

```bash
npx wrangler d1 create pharmacy-db
```

Copy the returned `database_id` into the `DB` entry in `wrangler.jsonc` (replace the all-zero
placeholder).

If you push your own copy of this project, keep the real id in the git-ignored
`wrangler.local.jsonc` instead and use `--config wrangler.local.jsonc` for remote commands;
the README section "Keep your database id out of git" has the exact commands.

## 3. Set the secrets

```bash
npx wrangler secret put SETUP_TOKEN
#  choose a long random value and keep it safe
npx wrangler secret put SESSION_TTL_HOURS
#  optional; defaults to 12
```

`PBKDF2_ITERATIONS` is a plain var in `wrangler.jsonc`. See `docs/DECISIONS.md` for the measured cost and the free-plan caveat.

## 4. Apply migrations to production

```bash
npx wrangler d1 migrations apply pharmacy-db --remote
```

`npm run db:migrate:local` applies the same migrations to the local database via the `DB` binding.

Do **not** run the demo seed against production.

## 5. Build and deploy

```bash
npm run verify
npm run build
npx wrangler deploy --config dist/pharmacy_app/wrangler.json
```

If you use `wrangler.local.jsonc`, build with `WRANGLER_CONFIG=wrangler.local.jsonc`
(`$env:WRANGLER_CONFIG = "wrangler.local.jsonc"` in PowerShell) before deploying.

The first visit to the deployed URL shows the setup screen. Use the same `SETUP_TOKEN` you stored in step 3.

## 6. Post-deploy checklist

- [ ] `/api/health` returns `{ ok: true }`.
- [ ] Setup creates exactly one admin; a second setup attempt returns 409.
- [ ] Login works; wrong password 8 times locks the IP for 15 minutes.
- [ ] Create a supplier, a medicine and a purchase with two different batches.
- [ ] A sale splits across the two batches (earlier expiry first).
- [ ] An expired batch cannot be sold.
- [ ] Print an 80 mm receipt and an A4 invoice.
- [ ] Return one unit and confirm the same batch quantity is restored.
- [ ] `/api/reports/reconciliation` reports no mismatches.
- [ ] Settings → Data export: Excel, PDF and CSV download with the expected rows.
- [ ] Settings → Remove old records is refused for a date inside the retention window.
- [ ] A full backup exists (section 7) before the first archive run.

## 7. Full backup and restore

Run this before any archive run, and keep at least one copy off the machine:

```bash
npx wrangler d1 export pharmacy-db --remote --output=backup.sql
```

`backup.sql` contains the schema and every row. Store it somewhere safe; it holds patient
and prescription data.

To restore, import the file into an **empty** database. Importing over a populated database
fails on duplicate keys.

```bash
# 1. Create a fresh database to restore into
npx wrangler d1 create pharmacy-db-restored

# 2. Import the dump
npx wrangler d1 execute pharmacy-db-restored --remote --file=backup.sql

# 3. Point the DB binding at the restored database_id in wrangler.jsonc, then deploy
npx wrangler deploy
```

Notes:

- `d1 export` includes the `d1_migrations` table, so a restored database reports its applied
  migrations correctly. Do not run `d1 migrations apply` against it again unless it reports
  pending migrations.
- Test a restore into a scratch database now and then; an untested backup is not a backup.
- The in-app archive purges detail rows only. Keep the backup from before the purge, because
  it is the only copy of those details once they are removed.

## Cost note

D1, Durable Objects and Workers have free-plan limits. Password hashing is the main CPU risk; the measured result is in `docs/DECISIONS.md`. If login fails with CPU-limit errors on the free plan, either lower `PBKDF2_ITERATIONS` within a defensible range or move to Workers Paid.
