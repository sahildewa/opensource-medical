-- Archived daily sales totals.
-- When old completed bills are purged, their money is folded into this table
-- first (in the same transaction) so the dashboard and reports keep showing the
-- correct history after the detail rows are gone.
CREATE TABLE IF NOT EXISTS sales_daily_totals (
  day TEXT PRIMARY KEY,
  bills INTEGER NOT NULL DEFAULT 0,
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_sales_daily_totals_day ON sales_daily_totals(day);

-- Payment-method breakdown for archived days, so the day report keeps matching
-- takings after the detail bills are removed.
CREATE TABLE IF NOT EXISTS sales_daily_methods (
  day TEXT NOT NULL,
  method TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  amount_paise INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, method)
);

-- Short-lived proof that the admin downloaded a fresh export before a purge.
CREATE TABLE IF NOT EXISTS export_tickets (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  range_from TEXT NOT NULL,
  range_to TEXT NOT NULL,
  datasets TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_export_tickets_user ON export_tickets(user_id, created_at);

-- Running totals for one archive job, so an interrupted purge that resumes over
-- several small requests still writes a single audit entry with full counts.
CREATE TABLE IF NOT EXISTS purge_runs (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  before TEXT NOT NULL,
  sales_count INTEGER NOT NULL DEFAULT 0,
  purchases_count INTEGER NOT NULL DEFAULT 0,
  schedule_count INTEGER NOT NULL DEFAULT 0,
  audit_count INTEGER NOT NULL DEFAULT 0,
  login_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  completed_at TEXT
);
