-- Sale type and delivery details on every bill. Counter is the default so
-- existing bills keep working.
ALTER TABLE sales ADD COLUMN sale_type TEXT NOT NULL DEFAULT 'counter';
ALTER TABLE sales ADD COLUMN delivery_address TEXT;
ALTER TABLE sales ADD COLUMN delivery_charge_paise INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_sales_type ON sales(sale_type);
