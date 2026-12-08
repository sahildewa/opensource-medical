-- A cancelled bill stays in place for audit. This row records the reversal:
-- how much money was refunded, how much credit was reversed, and why.
CREATE TABLE IF NOT EXISTS sale_cancellations (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  sale_id INTEGER NOT NULL UNIQUE,
  reason TEXT NOT NULL,
  refund_paise INTEGER NOT NULL DEFAULT 0,
  due_reversed_paise INTEGER NOT NULL DEFAULT 0,
  payment_methods TEXT,
  user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE restrict
);
