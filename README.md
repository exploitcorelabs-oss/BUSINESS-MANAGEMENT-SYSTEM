# BMS: business management system

One system for shops, wholesalers, restaurants, pharmacies, salons and service businesses: selling, stock, buying,
accounts, customers, staff and reports, for one location or many. A business turns on only the modules it needs.

- **Frontend:** React 19 + TypeScript (Vite), with layouts for desktop, tablet and phone, in English and Swahili
- **Backend:** Java 21, Spring Boot 3.5, Spring Security (JWT), JPA
- **Database:** PostgreSQL 16 with Flyway migrations
- **Local stack:** Docker Compose

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together and the assumptions made.

## Features

| Module | What you get |
| --- | --- |
| Sign-in | Email or username, "keep me signed in", forgotten password, email confirmation, two-step sign-in with recovery codes, guided setup for a new business |
| Dashboard | Revenue, profit, expenses and cash compared with the days before; what needs attention; best sellers, branches, staff and payment methods |
| Point of sale | Tiles with categories, barcode scanner or camera, line and whole-sale discounts, split payments, change, hold and resume, refunds, printed receipts, cash drawer shifts |
| Sales | Quotations, customer orders and invoices with due dates; one turns into the next |
| Customers | Contacts, groups, notes and follow-ups, credit limits, statements, who owes what by age |
| Stock | Per location; variants, batches and expiry dates, stock counts, transfers, spreadsheet import, full movement history, low-stock alerts |
| Purchasing | Reorder suggestions, purchase orders, goods received in parts, supplier invoices, payments, returns and balances |
| Accounting | Double-entry ledger that every transaction posts to; chart of accounts, journal, bank reconciliation, profit and loss, balance sheet, cash flow, trial balance; expenses |
| Staff | Employees, departments, clock in and out, attendance, leave, monthly payroll with payslips |
| Reports | 26 reports with period and branch filters, charts, print and CSV |
| Settings | Company details, tax, receipts, payment methods, modules, branches and warehouses, users, permissions per role, audit log |

### Roles

A new business starts with six roles. The owner can do everything; what the other five may do can be changed under
Settings, Roles and permissions.

| Role | Usual work |
| --- | --- |
| Owner | Everything, including settings, users and the audit log |
| Manager | Runs the day: sales, stock, purchasing, staff and reports |
| Cashier | Sells and takes payments; sees only their own sales, never cost prices |
| Salesperson | Quotations, orders, invoices and customers |
| Stock keeper | Products, counts, transfers and goods received |
| Accountant | Books, invoices, expenses, supplier payments, payroll and reports |

A user can also be tied to one branch. The API checks all of this on every request; the web app only hides what a
role cannot use.

### Upgrading an existing installation

The backend upgrades the database when it starts (migration `V5`). It puts existing stock and sales in a first branch and posts past sales, refunds,
expenses and stock to the new ledger. Users, passwords and history are kept. **Make a backup first**
(`scripts/backup-db.sh`), as with any upgrade.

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
| `APP_URL` | `http://localhost:3000` | Address of the web app, used in links in emails |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | none | Mail server for password resets and email confirmation. Without it, an owner sets new passwords |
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
cd frontend && npm test       # money arithmetic, CSV import, translations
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

## Not connected or not included

- **Subscription billing**, **card terminals**, **M-Pesa** and **bank feeds** are not connected. Payments are recorded,
  not charged, and the screens say so.
- Notifications appear inside the app; they are not sent by email or SMS.
- Payroll does not work out income tax or social security. Enter those amounts as deductions.
- Held sales stay on the device where they were made, and selling needs a connection.
- Stock is counted in whole units, so goods cannot be sold by fractions of a kilo.

[docs/ROADMAP.md](docs/ROADMAP.md) has the reasoning behind these limits.
