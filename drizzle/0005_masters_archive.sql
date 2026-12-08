-- Customers and doctors can now be archived like medicines and suppliers.
ALTER TABLE customers ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE doctors ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;

-- Bills keep their own copy of who was billed and which doctor prescribed, so
-- editing or archiving a master never rewrites an old bill.
ALTER TABLE sales ADD COLUMN customer_name TEXT;
ALTER TABLE sales ADD COLUMN customer_phone TEXT;
ALTER TABLE sales ADD COLUMN doctor_name TEXT;
ALTER TABLE sales ADD COLUMN doctor_reg_no TEXT;

UPDATE sales
SET customer_name = (SELECT c.name FROM customers c WHERE c.id = sales.customer_id),
    customer_phone = (SELECT c.phone FROM customers c WHERE c.id = sales.customer_id)
WHERE customer_id IS NOT NULL AND customer_name IS NULL;

UPDATE sales
SET doctor_name = (SELECT d.name FROM doctors d WHERE d.id = sales.doctor_id),
    doctor_reg_no = (SELECT d.registration_no FROM doctors d WHERE d.id = sales.doctor_id)
WHERE doctor_id IS NOT NULL AND doctor_name IS NULL;

CREATE INDEX IF NOT EXISTS idx_customers_active ON customers(is_active);
CREATE INDEX IF NOT EXISTS idx_doctors_active ON doctors(is_active);
