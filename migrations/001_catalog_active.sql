-- Execute ONCE in the selected, backed-up test database first.
-- Existing records remain active; disabling never deletes rows or relationships.
ALTER TABLE providers ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1;
