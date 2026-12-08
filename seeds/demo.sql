-- Local development only. Fictitious data; never use these credentials in production.
-- Dates are relative to today so the demo always has near-expiry and expired stock.

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('shop_name', 'MediStore Pharmacy'),
  ('shop_address', '12 Market Road, Pune, Maharashtra 411001'),
  ('shop_phone', '+91 90000 00000'),
  ('shop_gstin', '27AAAAA0000A1Z5'),
  ('shop_drug_license', 'MH-PUNE-20B-12345'),
  ('receipt_footer', 'Get well soon. Medicines once sold are not returnable without a bill.');

INSERT OR IGNORE INTO tax_rates (id, name, rate_bps, is_default) VALUES
  (1, 'GST 0%', 0, 0),
  (2, 'GST 5%', 500, 0),
  (3, 'GST 12%', 1200, 1),
  (4, 'GST 18%', 1800, 0);

INSERT OR IGNORE INTO counters (name, value) VALUES ('sale', 0), ('purchase', 0);

INSERT OR IGNORE INTO users (id, email, name, role, password_hash) VALUES
  (1, 'admin@medistore.local', 'Demo Admin', 'admin', '__PASSWORD_HASH__'),
  (2, 'pharmacist@medistore.local', 'Demo Pharmacist', 'pharmacist', '__PASSWORD_HASH__'),
  (3, 'cashier@medistore.local', 'Demo Cashier', 'cashier', '__PASSWORD_HASH__');

INSERT OR IGNORE INTO suppliers (id, name, phone, gstin, address) VALUES
  (1, 'Sunrise Distributors', '+91 98111 11111', '27AABCS1234A1Z1', 'Plot 4, MIDC, Pune'),
  (2, 'Greenleaf Medical Agency', '+91 98222 22222', '27AABCG5678B1Z2', 'Shop 8, FC Road, Pune');

INSERT OR IGNORE INTO customers (id, name, phone, address, credit_limit_paise) VALUES
  (1, 'Walk-in Customer', NULL, NULL, 0),
  (2, 'Ravi Kulkarni', '+91 98333 33333', 'Kothrud, Pune', 500000),
  (3, 'Asha Clinic', '+91 98444 44444', 'Deccan, Pune', 1000000);

INSERT OR IGNORE INTO doctors (id, name, registration_no, phone) VALUES
  (1, 'Dr. S. Deshpande', 'MH-12345', '+91 98555 55555'),
  (2, 'Dr. P. Nair', 'MH-67890', '+91 98666 66666');

INSERT OR IGNORE INTO products (id, name, generic_name, manufacturer, pack_size, unit_label, schedule, tax_rate_id, hsn_code, reorder_level_base) VALUES
  (1, 'Paracetamol 500 mg', 'Paracetamol', 'Cipla', 10, 'tablet', 'NONE', 3, '3004', 50),
  (2, 'Amoxicillin 500 mg', 'Amoxicillin', 'Sun Pharma', 10, 'capsule', 'H', 3, '3004', 30),
  (3, 'Azithromycin 500 mg', 'Azithromycin', 'Alkem', 3, 'tablet', 'H1', 3, '3004', 15),
  (4, 'Cetirizine 10 mg', 'Cetirizine', 'Dr Reddy''s', 10, 'tablet', 'NONE', 3, '3004', 40),
  (5, 'Metformin 500 mg', 'Metformin', 'USV', 15, 'tablet', 'NONE', 3, '3004', 60),
  (6, 'Pantoprazole 40 mg', 'Pantoprazole', 'Torrent', 10, 'tablet', 'H', 3, '3004', 30),
  (7, 'Ibuprofen 400 mg', 'Ibuprofen', 'Abbott', 10, 'tablet', 'NONE', 3, '3004', 40),
  (8, 'Vitamin C 500 mg', 'Ascorbic Acid', 'Mankind', 15, 'tablet', 'NONE', 2, '3004', 30),
  (9, 'Cough Syrup 100 ml', 'Dextromethorphan', 'Glenmark', 1, 'bottle', 'H', 3, '3004', 10);

INSERT OR IGNORE INTO product_barcodes (id, product_id, barcode, is_primary) VALUES
  (1, 1, '8901234567890', 1),
  (2, 2, '8901234567891', 1),
  (3, 3, '00012345600012', 1),
  (4, 4, '8901234567893', 1),
  (5, 5, '8901234567894', 1),
  (6, 6, '8901234567895', 1),
  (7, 7, '8901234567896', 1),
  (8, 8, '8901234567897', 1),
  (9, 9, '8901234567898', 1);

-- Opening batches. expiry uses month-end dates generated from today.
INSERT OR IGNORE INTO batches (id, product_id, supplier_id, batch_no, expiry, qty_on_hand_base, mrp_paise_per_pack, purchase_rate_paise_per_pack) VALUES
  (1, 1, 1, 'PCM-2401', date('now','start of month','-1 day'), 5, 2500, 1800),
  (2, 1, 1, 'PCM-2502', date('now','start of month','+2 months','-1 day'), 120, 2600, 1850),
  (3, 2, 2, 'AMX-2503', date('now','start of month','+8 months','-1 day'), 80, 9500, 7200),
  (4, 3, 1, 'AZI-2504', date('now','start of month','+18 months','-1 day'), 18, 12000, 9000),
  (5, 4, 2, 'CTZ-2505', date('now','start of month','+10 months','-1 day'), 100, 1800, 1200),
  (6, 5, 1, 'MET-2506', date('now','start of month','+12 months','-1 day'), 150, 3200, 2400),
  (7, 6, 2, 'PAN-2507', date('now','start of month','+1 months','-1 day'), 20, 4800, 3500),
  (8, 7, 1, 'IBU-2508', date('now','start of month','+6 months','-1 day'), 60, 2100, 1500),
  (9, 8, 2, 'VTC-2509', date('now','start of month','+4 months','-1 day'), 45, 2800, 2000),
  (10, 9, 1, 'CGH-2510', date('now','start of month','+9 months','-1 day'), 12, 11000, 8200);

-- Every opening batch gets a matching ledger row so reconciliation is clean.
INSERT OR IGNORE INTO stock_movements (id, product_id, batch_id, qty_base, kind, ref_type, note) VALUES
  (1, 1, 1, 5, 'opening', 'seed', 'Opening stock'),
  (2, 1, 2, 120, 'opening', 'seed', 'Opening stock'),
  (3, 2, 3, 80, 'opening', 'seed', 'Opening stock'),
  (4, 3, 4, 18, 'opening', 'seed', 'Opening stock'),
  (5, 4, 5, 100, 'opening', 'seed', 'Opening stock'),
  (6, 5, 6, 150, 'opening', 'seed', 'Opening stock'),
  (7, 6, 7, 20, 'opening', 'seed', 'Opening stock'),
  (8, 7, 8, 60, 'opening', 'seed', 'Opening stock'),
  (9, 8, 9, 45, 'opening', 'seed', 'Opening stock'),
  (10, 9, 10, 12, 'opening', 'seed', 'Opening stock');
