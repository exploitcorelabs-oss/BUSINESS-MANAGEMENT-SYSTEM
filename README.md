# BMS: business management and sales

A point-of-sale and back-office system for small and growing businesses. Staff add products by scanning
barcodes, sell by scanning at checkout, and every sale, payment, refund and stock change is recorded.

- **Frontend:** React 19 + TypeScript (Vite), responsive for desktop and tablet
- **Backend:** Java 21, Spring Boot 3.5, Spring Security (JWT), JPA
- **Database:** PostgreSQL 16 with Flyway migrations
- **Local stack:** Docker Compose

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together and the assumptions made.

## Features

| Area | What you get |
| --- | --- |
| Sign-in and setup | Create a business and its owner account; email + password sign-in; owner manages users and roles |
| Products | Add, edit, search, archive and restore; barcode unique per business; scanning a known barcode shows the existing product; products without barcodes |
| Camera scanning | Scan with a phone, tablet or laptop camera at checkout (continuous), on the product form, in product search and to receive stock (needs HTTPS, see below) |
| Checkout | Scanner-ready input that stays focused; repeat scans increase quantity; quantity edits, line discounts, removal; unknown-barcode quick add; F8 to pay |
| Payments | Cash, card and mobile money; split payments; change calculated for cash; duplicate-submit protection |
| Receipts | Sequential receipt numbers per business; printable receipt (80 mm friendly) |
| Sales history | Search by receipt number, date, cashier, payment method, status; full detail of items, payments and refunds |
| Refunds | Owner or manager refunds some or all items with a reason; restock only items marked sellable |
| Inventory | Automatic deduction on sale; receive stock and adjustments with a required reason; full movement history; low-stock alerts |
| Customers | Optional at checkout (walk-in by default); name, phone, email; purchase history |
| Reports | Date-filtered totals and transaction count, payments by method, refunds, sales by product, daily totals, stock and low-stock list, estimated gross profit; CSV export |
| Audit | Product changes, stock movements, sales, refunds, settings and user/role changes; history tables are append-only |
| Credit sales (deni) | Sell on a customer's account within a credit limit an owner or manager sets; record repayments by cash, card or mobile money; refunds to the account; printable statement; list of who owes money with aging (0–30, 31–60, 61–90, 90+ days) |
| Park a sale | Put a cart on hold with a name, serve the next customer, resume later (kept on the device); prices are refreshed on resume |
| Expenses | Record expenses by category, method and payee; void with a reason instead of deleting; totals by category; reports show estimated net profit |
| Purchasing | Suppliers; purchase orders received all at once or in parts, adding stock and optionally updating cost prices; reorder suggestions from the last 30 days of sales, low-stock levels and stock already on order |
| Cash drawer | Open a shift with a float, record cash in and out, close by counting the drawer; expected cash and shortage or overage worked out; optional setting to require an open shift before selling |

### Roles

| | Owner | Manager | Cashier |
| --- | :-: | :-: | :-: |
| Make sales, take payments | ✓ | ✓ | ✓ |
| See sales history | all | all | own sales only |
| Add customers | ✓ | ✓ | ✓ |
| Products, stock, refunds, reports | ✓ | ✓ | |
| Cost prices | ✓ | ✓ | hidden |
| Take credit repayments, open and close own cash drawer shift | ✓ | ✓ | ✓ |
| Allow credit and set limits, debtors list | ✓ | ✓ | |
| Expenses, suppliers, purchase orders | ✓ | ✓ | |
| Business settings, users, audit log | ✓ | | |

Permissions are enforced by the API on every request (URL rules and method checks); the web app only hides what a
role cannot use.

## Quick start with Docker Compose

Prerequisites: Docker with Compose v2.

```bash
docker compose up --build
```

Then open <http://localhost:3000>. The API is on <http://localhost:8080> and PostgreSQL on `localhost:5432`.

On first start with an empty database the backend creates a demo business (`SEED_DEMO_DATA=true` in
`docker-compose.yml`) with ten products, a customer and three sales.

### Development test accounts

| Role | Email | Password |
| --- | --- | --- |
| Owner | `owner@demo.local` | `Demo1234!` |
| Manager | `manager@demo.local` | `Demo1234!` |
| Cashier | `cashier@demo.local` | `Demo1234!` |

These exist only when demo seeding is on. Never enable seeding in production. You can also create a new business
from the sign-in page ("Create an account").

Barcodes to try at checkout: `6001234500011` (water), `6001234500028` (juice), `6001234500035` (cola).

## Running without Docker

Prerequisites: Java 21, Maven 3.9+, Node.js 20.19+ or 22+, PostgreSQL 14+.

```bash
# 1. Database (once)
createuser -P bms            # password: bms
createdb -O bms bms
createdb -O bms bms_test     # only needed for backend tests

# 2. Backend (http://localhost:8080). Flyway creates the schema on start.
cd backend
SEED_DEMO_DATA=true mvn spring-boot:run

# 3. Frontend (http://localhost:5173), proxies /api to :8080
cd frontend
npm install
npm run dev
```

## Configuration

Backend environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DB_URL` | `jdbc:postgresql://localhost:5432/bms` | JDBC URL |
| `DB_USER` / `DB_PASSWORD` | `bms` / `bms` | Database credentials |
| `JWT_SECRET` | dev-only value | HMAC key for sign-in tokens, at least 32 bytes. **Set a long random value outside development.** |
| `JWT_TTL_MINUTES` | `720` | How long a sign-in lasts |
| `REGISTRATION_ENABLED` | `true` | Whether anyone can create a new business from the sign-in page |
| `SEED_DEMO_DATA` | `false` | Create the demo business when the database is empty |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated origins allowed to call the API directly |
| `PORT` | `8080` | HTTP port |

In Docker Compose the web app's nginx proxies `/api` to the backend, so the browser uses a single origin.

## Barcode scanners

The New sale screen works with any USB or Bluetooth scanner in keyboard (HID) mode that sends **Enter** after the
code, which is the factory default for most scanners. The scan box keeps focus after each scan, after removing an
item and after closing dialogs. Typing a product name and pressing Enter also works: one match is added, several
show a picker. On the product form, scanning into the Barcode field moves to Name instead of submitting.

### Camera scanning

Where there is no hardware scanner, the **Camera** button reads barcodes with the device camera:

- **New sale:** the camera stays open and adds each item it reads, with a beep. Holding an item in view adds it
  once; move it away and back to add another. An unknown code, several matches or an error closes the camera so
  the cashier can act (for example "Add as new product").
- **Product form:** fills the Barcode field, warns if the code is already registered, and moves to Name.
- **Products search:** searches for the scanned code. **Inventory:** "Scan to receive" opens Receive stock for the
  scanned product.

It reads EAN-13/8, UPC-A/E, Code 128/39/93, ITF, Codabar, QR and Data Matrix. It uses the browser's built-in
barcode detector where there is one (Chrome on Android) and otherwise a ZXing WebAssembly reader bundled with
the app (Safari, Firefox, desktop Chrome), loaded only when the camera is first opened. On phones it prefers
the back camera; with several cameras a picker appears and the choice is remembered, and a light toggle appears
where the device supports it.

**Browsers only allow the camera on `https://` addresses or on `localhost`.** On a plain `http://` address such
as `http://<server-ip>:3000` the camera button explains this and the typed or USB-scanner input keeps working.
To use cameras on other devices, put the app behind HTTPS: a domain name with a reverse proxy that obtains a
certificate (for example Caddy or nginx with Let's Encrypt) in front of port 3000.

## Tests

```bash
cd backend && mvn test        # API tests against the bms_test database (TEST_DB_URL to override)
cd frontend && npm test       # checkout arithmetic and payment rules
cd frontend && npm run build  # type check and production build
```

The backend tests register a fresh business per test, and cover: barcode uniqueness and duplicate handling;
a full sale (receipt, split payment with change, stock deduction, history snapshot); duplicate submission; a
failed sale leaving no partial records; negative-stock setting; partial refunds with and without restock;
report reconciliation with sales, payments and refunds; role enforcement; and isolation between businesses.

## Health check and backups

- Health: `GET /actuator/health` (also `/actuator/health/liveness` and `/readiness`). Through the web app:
  `http://localhost:3000/actuator/health`.
- Backups: `scripts/backup-db.sh` writes a compressed `pg_dump` of the Compose database to `./backups` and keeps the
  last 14. Run it on a schedule, for example nightly with cron:
  `0 2 * * * cd /path/to/BUSINESS-MANAGEMENT-SYSTEM && scripts/backup-db.sh`
- Copy backups to another machine or cloud storage; a backup on the same disk does not survive a disk failure.
- Restore with `scripts/restore-db.sh backups/<file>.sql.gz` (replaces all data, asks for confirmation).
  Test a restore regularly.
- For a managed PostgreSQL service, use its automated backups and point-in-time recovery instead.

## Project layout

```
backend/    Spring Boot API (com.bms.*), Flyway migrations in src/main/resources/db/migration
frontend/   React app: pages/, components/, api/ (typed client), lib/ (money math, formatting)
scripts/    Database backup and restore
docs/       Architecture notes and assumptions
```

## Not in this MVP

Multi-branch inventory, accounting and marketplace integrations, commissions, approval workflows, offline mode and
credit sales (customer balances) are out of scope. See the architecture notes for how the design leaves room for them.
