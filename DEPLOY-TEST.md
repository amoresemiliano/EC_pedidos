# Taquería Maravillas · EC Pedidos (revision 6)

## Phase 1 — UI and read-only verification

If revision 4 or 5 is already installed, upload only index.html, style.css and app.js.
If revision 3 is installed, also upload brand.js and order-pdf.js.
Upload ONLY the changed runtime files to the existing password-protected
`sistemas/comprasWS-test/` folder. This revision (after aa7a1c7) changes:
- index.html, style.css, app.js, brand.js, order-pdf.js
- backend/auth.php, backend/login.php, backend/lists.php, backend/orders.php, backend/users.php

Keep the existing working `backend/db_connect.php` in the server, including its
rotated password and temporary test-only write guard. Keep the test .htaccess.
The providers.php and products.php files from aa7a1c7 are still required.
Never upload SQL, tests, or deployment notes into the public web folder.

Acceptance (no DB writes):
1. Log in using the same system account, full logo in login; shortened logo and
   "Compras" inside. Provider, products and summary stacked at every width.
2. Select Maíz Maya; the product dropdown should enable and show the catalog
   relations (26 products in the supplied export, before any data changes).
   Type "maiz maya", "pinon", "limon" without accents; clear with the X.
3. Add a product, download the draft PDF and verify prices, amounts and totals.
   A zero/missing catalog price is marked pending, never silently estimated.
4. Download an old order: prices that were not stored are marked unknown.
5. In Configuration: all four administration modals have a compact toolbar, accent-insensitive search,
   Todos / Activos / Inactivos filters, and save/clear/close controls; activation
   buttons remain in Actions. They report pending
   MySQL setup until their columns are enabled.
6. Export CSV: UTF-8 BOM + semicolon + CRLF for Excel. Verify accented names.

## Phase 2 — persistent states and actual order write tests
Requires a backup and a separate MySQL test DB on the same Bluehost account.
Do not remove the write guard while pointing at production. Copy the schema/data
using cPanel and phpMyAdmin, configure only the test db_connect.php connection,
and verify `SELECT DATABASE();` points to the clone.
Check for all five columns in that cloned database before running migrations:

SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
AND ((TABLE_NAME IN ('products','providers','users','list_options') AND COLUMN_NAME='is_active')
OR (TABLE_NAME='order_items' AND COLUMN_NAME='unit_price'));

Run statements in migrations/001_catalog_active.sql and
migrations/002_users_lists_order_prices.sql ONLY for missing columns. Existing
status defaults to active and historical unit_price remains NULL.
Only after confirming the database is isolated, remove the test-only write
guard from the TEST copy of db_connect.php. Keep folder password protection.
Do not change production or merge main until the end-to-end tests are approved.

**Test persistent actions:** deactivate/reactivate a test product/provider;
reload; verify hidden only from new orders. Deactivate a test regular user;
they cannot access the API after deactivation; reactivate. Disable list values,
verify they disappear from available choices but remain visible in admin.
Confirm no self-disable of the logged-in administrator.
Set a test catalog price (EUR), save a test order, download its official PDF,
then change catalog price; historical PDF must retain the saved unit price.
Verify exact cents, known subtotals, and unknown prices separately. No real
WhatsApp message should be sent during test.

## Business contacts
brand.js contains the supplied logo, confirmed business contact details, hours and brand tagline. The business address, hours, phone and email appear opposite the supplier in the header. Only the tagline, heart, taco, rectangular Mexican flag artwork, website and page numbering appear in the footer. Update only with confirmed business details.

## Local verification
`node --test tests/catalog-pdf.test.cjs` checks selection lifecycle with
a TomSelect mock, accent-insensitive search, eligibility, pricing, PDF structure
and CSV Unicode round-trip. PHP/MySQL and real TomSelect/mobile acceptance
must be verified on the isolated hosting test deployment.
