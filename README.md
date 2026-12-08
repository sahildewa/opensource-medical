# MediStore — pharmacy counter app

A small, self-hosted billing and stock app for a single pharmacy counter: batch and expiry
tracking, FEFO billing, printed bills, returns and an auditable stock ledger. It runs on your
own computer with Cloudflare's local tools and can be put online on Cloudflare's free plan.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Disclaimer — please read

**This is a demo and learning project.** It is shared so that people can read the code and
learn how an app like this is built.

- It is provided for education and learning, and it is provided **"as is", without warranty of
  any kind**, as stated in the [MIT licence](LICENSE).
- It is **not certified, approved or guaranteed to comply** with the Drugs and Cosmetics Act
  and Rules, GST rules, or any other Indian law. It is not legal, medical or accounting advice.
- Anyone who runs a real pharmacy with it is **solely responsible** for their own drug licence,
  for prescription and Schedule H / H1 / X register requirements, for GST and invoice rules,
  for data privacy laws, for records and backups, and for testing it thoroughly before
  relying on it on a live counter.
- The author accepts **no liability** for any loss, legal issue or harm arising from its use.
- All demo data in this repository is **fictional**.

If you need software you can legally depend on in a regulated pharmacy, use a system from a
vendor who supports it and check it against your own legal and tax obligations.

## Features

- Batch-wise stock with expiry dates, and FEFO (first expiry, first out) billing.
- 80 mm thermal receipt and A4 tax invoice, with medicine type on each line.
- Optional customer name and phone on a walk-in bill, without creating a customer record.
- Purchases, suppliers, customers, doctors and stock adjustments.
- Sales returns and bill cancellation with stock restoration and an audit record.
- Schedule H1/X register entries and prescription fields on a bill.
- Staff accounts with admin, pharmacist and cashier roles.
- Dashboard, low-stock and expiry watchlists, ledger reconciliation.
- Excel / PDF / CSV export and a retention-aware archive; database backup commands.

## Quick start (copy-paste)

You need **Node.js 20 or newer** and **Git** installed first. Then paste the whole block for your
system into a terminal — it clones the project, installs it, creates a local database, loads the
fictional demo data and starts the app.

**Windows (PowerShell):**

```powershell
git clone https://github.com/sahildewa/opensource-medical.git pharmacy-app
cd pharmacy-app
npm install
Copy-Item .dev.vars.example .dev.vars
npm run db:migrate:local
npm run seed:demo:local
npm run dev
```

**macOS / Linux:**

```bash
git clone https://github.com/sahildewa/opensource-medical.git pharmacy-app
cd pharmacy-app
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run seed:demo:local
npm run dev
```

Open <http://localhost:5173> and sign in with `admin@medistore.local` / `Pharmacy@123`.

Stop the app with `Ctrl+C`. Later starts only need `npm run dev` from inside the `pharmacy-app`
folder. No Cloudflare account is needed for local use.

## Run it on your computer

You do not need a Cloudflare account for this. Everything runs locally. These are the same steps
as above, explained one at a time in case something needs a closer look.

### What to install first

1. **Node.js 20 or newer** — download from <https://nodejs.org/en/download>. The LTS installer
   is fine. Check it with `node -v`.
2. **Git** — download from <https://git-scm.com/downloads>. Check it with `git --version`.

### Steps (run them in this order)

**1. Get the code and enter the folder:**

```bash
git clone https://github.com/sahildewa/opensource-medical.git pharmacy-app
cd pharmacy-app
```

**2. Install the dependencies:**

```bash
npm install
```

**3. Create your local settings file** from the example. It only holds a local setup token;
it is git-ignored.

macOS / Linux:

```bash
cp .dev.vars.example .dev.vars
```

Windows PowerShell:

```powershell
Copy-Item .dev.vars.example .dev.vars
```

**4. Create the local database and apply the migrations:**

```bash
npm run db:migrate:local
```

**5. Load the fictional demo data** (three staff accounts, a few medicines, batches and
customers):

```bash
npm run seed:demo:local
```

**6. Start the app:**

```bash
npm run dev
```

Open the URL it prints, normally <http://localhost:5173>, and sign in.

### Demo accounts (local only — fictional)

| Email | Password | Role |
| --- | --- | --- |
| `admin@medistore.local` | `Pharmacy@123` | Admin |
| `pharmacist@medistore.local` | `Pharmacy@123` | Pharmacist |
| `cashier@medistore.local` | `Pharmacy@123` | Cashier |

These accounts exist **only** in your local demo database. A fresh production database has no
users at all: the first visit shows a setup screen where you create your own admin account.

> **Never use these demo emails or passwords on a live site.** Change them immediately if you
> ever copy demo data anywhere real, and do not run `npm run seed:demo:local` against the
> remote database.

## Put it live on Cloudflare (free plan)

The first deploy starts with an **empty database**: no users, no medicines, no data. You create
the first admin yourself at the end.

**1. Create a free Cloudflare account** at <https://dash.cloudflare.com/sign-up>.

**2. Log in from this folder:**

```bash
npx wrangler login
```

Your browser opens; approve the login.

**3. Create the D1 database:**

```bash
npx wrangler d1 create pharmacy-db
```

Copy the `database_id` value it prints (a UUID).

**4. Give the database id to Wrangler.** Open `wrangler.jsonc` and replace the all-zero
placeholder in `d1_databases[0].database_id` with the UUID you copied:

```jsonc
"database_id": "paste-your-uuid-here",
```

If you plan to publish your copy of this project, read
[Keep your database id out of git](#keep-your-database-id-out-of-git) first.

**5. Apply the migrations to the remote database:**

```bash
npx wrangler d1 migrations apply pharmacy-db --remote
```

**6. Set the first-run setup token** (a long random value; you will paste it into the setup
screen). Generate one with:

```bash
node -e "console.log(crypto.randomUUID() + crypto.randomUUID())"
```

Then store it as a Cloudflare secret and paste the value when asked:

```bash
npx wrangler secret put SETUP_TOKEN
```

**7. Build and deploy:**

```bash
npm run build
npx wrangler deploy --config dist/pharmacy_app/wrangler.json
```

**8. Open the URL** that Wrangler prints (it looks like
`https://pharmacy-app.<your-subdomain>.workers.dev`).

**9. Create the first admin account.** Enter the `SETUP_TOKEN` from step 6, then your email,
name and password. Setup works only while the database has no users; a second attempt is
refused.

### If something goes wrong

| Message or symptom | What to do |
| --- | --- |
| `Couldn't find a D1 DB with the id ...` or `database_id is required` | Step 4 was skipped or the placeholder is still there. Paste the real UUID from step 3. |
| `Your auth token has expired` / login prompts again | Run `npx wrangler login` and retry. |
| `no such table` when you open the app | The migrations did not run. Re-run step 5 (remote) or `npm run db:migrate:local` (local). |
| The page loads but every API call returns 401 | Sign in again. If you just deployed, make sure you finished step 9 to create the admin. |
| Setup says the app is already set up | A user already exists. Sign in instead, or use a different database. |
| `Port 5173 is in use` | Stop the other dev server, or run `npm run dev -- --port 5174`. |
| Camera scanning does nothing | Your browser lacks `BarcodeDetector`. Use a USB/Bluetooth barcode scanner in the search box instead. |
| Build fails after editing the schema | Run `npm run db:generate`, review the new file in `drizzle/`, then apply it locally and remotely. |

### Keep your database id out of git

The repository ships with a placeholder `database_id` so a fresh clone cannot point at someone
else's database. If you push your own copy, keep your real id in the **git-ignored**
`wrangler.local.jsonc` instead of `wrangler.jsonc`:

**1. Make your own config and paste the real id into it:**

macOS / Linux:

```bash
cp wrangler.jsonc wrangler.local.jsonc
```

Windows PowerShell:

```powershell
Copy-Item wrangler.jsonc wrangler.local.jsonc
```

**2. Build with your config.**

macOS / Linux:

```bash
WRANGLER_CONFIG=wrangler.local.jsonc npm run build
```

Windows PowerShell:

```powershell
$env:WRANGLER_CONFIG = "wrangler.local.jsonc"
npm run build
```

**3. Deploy and migrate with the same config:**

```bash
npx wrangler deploy --config dist/pharmacy_app/wrangler.json
npx wrangler d1 migrations apply pharmacy-db --remote --config wrangler.local.jsonc
```

`wrangler.local.jsonc` is listed in `.gitignore`, so it is never committed. Local development
and `npm run dev` keep working with the placeholder in `wrangler.jsonc`.

## Tech stack

- Cloudflare Workers, D1 (SQLite) and a Durable Object for login throttling
- Hono for the API, Drizzle ORM and migrations
- React 19, Vite, Tailwind CSS v4
- Vitest for unit tests, Wrangler for local and remote runs

## Project structure

```
worker/        Hono API, auth, Durable Object, Drizzle schema
shared/        Pure logic: money, tax, expiry, FEFO, units, validation (+ tests)
src/           React single-page app
drizzle/       SQL migrations, applied with Wrangler
seeds/         Fictional demo data
scripts/       Demo seeder, smoke test, hash measurement
docs/          Specification, decisions, deployment and manual test guides
```

## Tests and checks

```bash
npm run typecheck   # TypeScript, app and worker
npm run lint        # ESLint
npm test            # Vitest unit tests
npm run verify      # all of the above plus a production build
```

`npm run smoke` is an end-to-end API check. It needs the dev server running in another
terminal and a freshly seeded local database (it sells out one medicine and cancels the bill).

## Contributing

Issues and pull requests are welcome. Keep changes small and focused, add or update tests for
logic changes, and run `npm run verify` before opening a pull request.

## Licence

[MIT](LICENSE) — you may use, change and share this software, including commercially. The
educational intent is described in the disclaimer above, not in the licence text.

## Publishing your own copy

If you copy this project and publish it yourself, publish from a **clean copy with no history**:

1. Copy the project to a new folder, leaving out `node_modules`, `dist`, `.wrangler`, `.git`,
   `*.log`, `.dev.vars` and `wrangler.local.jsonc`.
2. In the new folder:

```bash
git init -b main
git add .
git commit -m "Initial public release"
```

3. Create an **empty** repository on GitHub (no README, licence or .gitignore).
4. Connect and push:

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

5. Check that no secret files were included:

```bash
git ls-files | grep -Ei "\.dev\.vars|\.wrangler|node_modules|^dist/|\.log$|wrangler\.local"
```

That command should print nothing. Keep your own deployment working from the clean copy by
copying `wrangler.local.jsonc` and `.dev.vars` into it (both are git-ignored).
