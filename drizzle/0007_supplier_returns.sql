-- Expired stock may be written off or returned to a supplier, but still may
-- never be sold. A one-row flag is only set inside the same atomic batch as an
-- approved return/write-off, so a concurrent sale can never use it.
CREATE TABLE IF NOT EXISTS stock_ops (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  allow_expired INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO stock_ops (id, allow_expired) VALUES (1, 0);

DROP TRIGGER IF EXISTS trg_batches_block_expired_sale;
CREATE TRIGGER trg_batches_block_expired_sale
BEFORE UPDATE OF qty_on_hand_base ON batches
WHEN NEW.qty_on_hand_base < OLD.qty_on_hand_base
  AND NEW.expiry < date('now', '+330 minutes')
  AND COALESCE((SELECT allow_expired FROM stock_ops WHERE id = 1), 0) = 0
BEGIN
  SELECT RAISE(ABORT, 'EXPIRED_BATCH');
END;

CREATE TABLE IF NOT EXISTS supplier_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  note_no TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  batch_id INTEGER NOT NULL,
  qty_base INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'sent',
  claim_value_paise INTEGER NOT NULL DEFAULT 0,
  credit_amount_paise INTEGER,
  credit_received_at TEXT,
  user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE restrict,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE restrict,
  FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE restrict
);

CREATE INDEX IF NOT EXISTS idx_supplier_returns_supplier
  ON supplier_returns(supplier_id, created_at);
CREATE INDEX IF NOT EXISTS idx_supplier_returns_batch ON supplier_returns(batch_id);

CREATE TABLE IF NOT EXISTS stock_writeoffs (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  ref TEXT NOT NULL UNIQUE,
  product_id INTEGER NOT NULL,
  batch_id INTEGER NOT NULL,
  qty_base INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE restrict,
  FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE restrict
);

CREATE INDEX IF NOT EXISTS idx_stock_writeoffs_batch ON stock_writeoffs(batch_id);
