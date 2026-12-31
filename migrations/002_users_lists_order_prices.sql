-- Execute only in the selected backed-up, isolated TEST database first.
-- Inspect each column before running its statement. Do not run an existing column again.
ALTER TABLE users ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE list_options ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1;
-- NULL means no price was recorded. Historical orders retain this distinction.
ALTER TABLE order_items ADD COLUMN unit_price DECIMAL(10,2) NULL DEFAULT NULL;
