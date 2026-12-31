# Revision: catalog status, PDFs and HORECA design

## Deploy to the password-protected test folder only
Copy these runtime files together, keeping their paths:
- index.html, style.css, app.js, order-pdf.js
- backend/auth.php, backend/login.php, backend/products.php, backend/providers.php,
  backend/orders.php, backend/lists.php, backend/users.php

Keep the working server-side backend/db_connect.php (including the test write
guard and rotated DB password), .htaccess, logo.png and all other existing assets.
Do not upload the GitHub database connection file, SQL files, tests or this guide
into a publicly served folder. HTTPS and PHP 7.3+ required for session cookies.
Log in again after uploading. Sessions are scoped to each installation.

## First check (read-only)
Using an existing provider with assigned products, confirm the products list is
restricted, select a product, add a quantity, download the draft PDF and download
the PDF of an existing historic order. No order or catalog write is required.
The status columns show Pending until the DB has the two columns.

## Enable catalog changes only in an isolated DB
Back up and clone the database to another MySQL database in the same hosting
account. Verify the selected database with SELECT DATABASE(); inspect
SHOW COLUMNS FROM products LIKE 'is_active'; and the equivalent for providers.
If absent, run migrations/001_catalog_active.sql once in the test database;
if already present for one table, run only the missing statement.
Configure the test-only database connection with the test DB credentials;
verify it is not the production DB before removing the temporary write guard from
the TEST copy. Keep the cPanel directory password. No migration automatically runs
on GET. Never deactivate or create records against production for tests.

## Acceptance
- Admin can deactivate/reactivate a product and a provider, reload, and see the
  persistent state. Inactive rows remain visible in admin; checkout hides them.
- Changing provider clears incompatible drafts after confirmation. Reusing an
  old order with unavailable products is blocked; its historic PDF still works.
- A user without admin role cannot change catalog status, users or lists.
- A draft PDF does not write to DB. Save and download PDF creates one historic
  order with its reference. WhatsApp opens only after a successful order save;
  do not actually send messages during tests.
- Refresh, log out, log in; production and test retain separate sessions.
- No real changes or merge to main until the user approves.

## Local verification
Run from the repo root: node --test tests/catalog-pdf.test.cjs
PHP/MySQL end-to-end verification requires the actual protected hosting test environment.
