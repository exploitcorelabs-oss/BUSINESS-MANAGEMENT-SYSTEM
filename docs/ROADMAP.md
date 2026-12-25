# Redesign roadmap

How the sales MVP becomes a full business management system. Written after an audit of the code and a study of
seven reference products; each phase lists what it changes and what it deliberately leaves alone.

## 1. Audit of the MVP

**Stack:** React 19 + TypeScript (Vite) · Spring Boot 3.5 / Java 21 · PostgreSQL 16 with Flyway · JWT sign-in.

**Kept, because it is sound:** atomic sales with row locks, idempotent submission, price snapshots, append-only
history enforced by triggers, tenant filtering from the server-side user, cents-exact totals in the browser,
camera and USB scanning, credit ledger, purchase orders, cash drawer shifts, English/Swahili.

| Area | Problem found | What we do |
| --- | --- | --- |
| Shell | 13 flat links, no grouping, search, notifications or context | Grouped sidebar, top bar, command search, notification centre, branch switcher |
| Visuals | One stylesheet of ad-hoc rules, system font, text glyphs as icons, no charts | Design tokens, a UI typeface, one icon set, a component library, SVG charts |
| Sign-in | A bare card; no reset, remember-me, verification or second factor | Split-screen sign-in and the whole account lifecycle |
| Dashboard | Four numbers for today | Period filters, comparison with the period before, trends, cash flow, branches |
| Checkout | Table only; slow on a touchscreen; no way to browse | Tile grid with categories, touch cart, phone layout with a cart sheet |
| Roles | Three fixed roles checked by name | Permissions; six roles whose permissions the owner can edit |
| Stock | One quantity per product | Stock per location, transfers, batches and expiry, SKU, variants, services |
| Buying | Orders only | Goods receipts, supplier invoices, payments, returns and balances |
| Selling | Counter sales only | Quotations, customer orders and invoices with due dates |
| Accounting | None: profit is an estimate | Double-entry ledger posted by every transaction |
| Missing | CRM, staff, branches, onboarding, modules | Built as modules a business can turn on or off |

## 2. What the reference products do well

Used for principles, not looks.

| Product | What we take from it |
| --- | --- |
| Odoo | A register session: count the float, sell, count again, post the difference to the books. Modular apps |
| Zoho Books | Receivables and payables split into current and overdue on the dashboard, each opening its list |
| ERPNext | "Stock received but not billed": goods and the supplier's invoice arrive at different times and both must balance |
| NetSuite | Reminders: a short list of things that need someone, with a count and a link, shown only when there are any |
| Dynamics 365 Business Central | A home page per role; navigation in few levels; search that jumps to any page |
| Square for Retail | A tile grid with categories above it, for items without a barcode |
| Lightspeed Retail | Clear split between Sell, Catalog, Inventory, Customers, Reporting and Setup; keyboard shortcuts at the till |

## 3. Design direction

- **Ink and petrol.** A dark ink sidebar frames a white workspace. One action colour. Marigold marks the brand
  and the current place, nothing else. Status colours always come with a word or an icon.
- **Numbers first.** Tabular figures in every table, amounts right-aligned, one size of page heading.
- **Panels, not floating cards.** Hairline borders, 6 px corners, shadow only on things that float above the page.
- **Same page anatomy everywhere:** heading and main action, then filters, then the table, then paging.
- **Phones get their own layout:** bottom navigation, tables that turn into lists, a cart sheet at checkout.

## 4. Architecture decisions

- **Ledger.** Every transaction posts a balanced journal entry in the same database transaction. A deferred
  constraint rejects an unbalanced entry. Inventory in the books always equals stock on hand × cost price.
- **Locations.** `products.stock_quantity` stays the total; `branch_stock` holds it per store or warehouse.
- **Invoices are sales.** An invoice is a sale on credit with a due date, so stock, tax, refunds and reports
  need no second code path.
- **Permissions** are authorities on the request, resolved from the database every time.
- **Modules** hide navigation and block writes on the server. Turning one off never deletes data.

## 5. Phases

1. Research and audit · 2. Design system · 3. Authentication and onboarding · 4. Core modules ·
5. Advanced modules · 6. Testing and refinement

## 6. Deliberately not included

- **Fractional quantities** (selling by weight). Stock is whole units throughout; changing it touches every table.
- **Serial number capture at the till.** Batches and expiry dates are tracked and used first-expired-first-out.
- **Statutory payroll rules.** Allowances and deductions are typed in; tax bands differ by country and year.
- **Card terminals and mobile money APIs.** Payments are recorded, not charged.
- **Subscription billing.** The screen says it is not connected.
- **Offline selling.**
