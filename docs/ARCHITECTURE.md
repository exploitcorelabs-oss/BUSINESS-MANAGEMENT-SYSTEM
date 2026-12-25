# Architecture

## Overview

```
Browser (React SPA) ──/api──▶ Spring Boot API ──JDBC──▶ PostgreSQL
                    (nginx in Compose, Vite proxy in dev)
```

The API is stateless. Sign-in returns a signed JWT (HS256) carrying the user id, business id and role. On every
request the API loads the user from the database, so deactivating a user or changing their role takes effect
immediately, not when the token expires.

## Backend packages (`com.bms`)

| Package | Responsibility |
| --- | --- |
| `security` | JWT issue/verify, request authentication, URL role rules, login attempt limiting |
| `business` | Business settings (currency, timezone, tax, negative stock, discounts, receipt prefix) |
| `user` | Registration, sign-in, password change, user management, staff list |
| `product` | Product catalogue and barcode lookup |
| `inventory` | Stock movements, receiving and adjustments |
| `sale` | Checkout, payments, receipts, refunds, sales search |
| `customer` | Customers |
| `report` | SQL reports and CSV export |
| `credit` | Customer credit ledger and repayments |
| `accounting` | Chart of accounts, ledger posting, journal, statements, reconciliation |
| `branch` | Branches and warehouses, the branch of the current request |
| `purchasing` | Suppliers, orders, goods receipts, supplier invoices, payments, returns |
| `crm` | Contacts, notes and follow-ups |
| `hr` | Employees, attendance, leave, payroll |
| `expense`, `shift` | Expenses; cash drawer shifts |
| `dashboard`, `notification`, `search` | Read-only views across modules |
| `module` | Which modules a business has on; blocks writes to the others |
| `mail` | Password reset and email confirmation messages |
| `audit` | Append-only audit log |
| `seed` | Demo data for development |
| `common` | Errors, paging, money rounding, date ranges, CSV |

## Key design decisions

**One ledger.** Every sale, refund, purchase, payment, expense, stock change and payroll posts a balanced journal entry
in the same transaction. A deferred database constraint rejects an entry that does not balance. Entries are reversed,
never edited. Stock in the books equals stock on hand × cost price.

**Branches.** The client sends the chosen branch in `X-Branch-Id`; the server checks that it belongs to the business and
that the user may work there. `branch_stock` holds quantities per location, `products.stock_quantity` the total.

**Permissions.** Roles map to permissions stored per business. They are loaded with the user on every request, so a
change takes effect at once.

**Multi-business ready.** Every business-owned row has `business_id`, and every query filters by the signed-in
user's business, taken from the server-side user record, never from request input. Barcode uniqueness is per
business (`UNIQUE (business_id, barcode)`). Tests check that one business cannot read or sell another's products.

**Atomic sales.** `SaleService.create` runs in one database transaction: lock the business row (serialises receipt
numbering and the duplicate check), lock the products in id order (prevents overselling and deadlocks), price every
line from the database, validate payments, save the sale, items and payments, write one stock movement per line,
and write the audit entry. Any failure rolls back everything; a failed sale does not consume a receipt number.

**Duplicate submissions.** The client generates a `clientRequestId` (UUID) per cart and sends it with the sale;
`UNIQUE (business_id, client_request_id)` plus the business lock makes a repeated request return the original sale.
The UI also disables the button while submitting.

**Server-side pricing.** The client sends product ids, quantities and discounts only. The server uses current prices
and tax rates. The client also sends the total it displayed; if prices changed in between, the sale is refused
(`PRICE_CHANGED`) and the cart refreshes, so the cashier never charges an amount they did not see.

**History snapshots.** Sale items store product name, barcode, category, unit price, cost price, tax rate and tax as
they were at the time of sale. Editing a product never changes past sales.

**Payments.** `amount_tendered` is what the customer handed over; `amount` is what the payment contributed to the
sale. Card and mobile money cannot exceed the amount due; any excess must be cash and becomes change. The applied
amounts always add up exactly to the sale total, which is what makes payment reports reconcile with sales.

**Refunds.** Recorded against the original sale with items, quantities, amounts, reason, method, user and time. Each
line's refund is a pro-rata share computed cumulatively (the last unit gets the remainder), so repeated partial refunds
add up exactly to the line total. Items go back into stock only when the refunding user marks them sellable.

**Append-only history.** Database triggers reject `DELETE` on sales, sale items, payments, refunds, refund items,
stock movements and the audit log. There are no delete endpoints; products are archived instead.

**Money and time.** Money is `NUMERIC(14,2)` and `BigDecimal`, rounded half-up per line. The frontend mirrors the
same arithmetic in integer cents (BigInt) so the displayed total equals the stored one. Timestamps are stored as
`TIMESTAMPTZ` (UTC) and shown in the business timezone; report date filters are whole days in that timezone.

## Reports

- Sales are counted by completion time; refunds by refund time. Net sales = sales total − refunds in the period.
- Payments by method sum the applied amounts, so they equal the sales total.
- Estimated gross profit = (revenue excluding tax − cost × quantity) for items that had a cost price when sold, net
  of refunded quantities. It is labelled as an estimate, and revenue from items without a cost price is shown
  separately.

## Assumptions

- Stock is counted in whole units. Selling by weight or volume would need decimal quantities.
- Prices have two decimal places in the business currency. Currencies without minor units (e.g. JPY, UGX) still
  store two decimals.
- Tax is a single rate per product; the business chooses whether prices include tax.
- Discounts are amounts per line, and can be turned off in settings.
- One email belongs to one account across the system (an email cannot be used in two businesses).
- Cashiers can add customers at checkout but cannot edit them; customer purchase history is visible to all roles
  (cashiers see only purchases they rang up).
- The login attempt limiter is in memory per instance; behind several instances use a shared store.
- Receipt printing uses the browser print dialog; direct ESC/POS printer integration is not included.

## Extending

- **Offline mode:** `client_request_id` already makes sale submission idempotent, which is the basis for queuing
  sales offline and replaying them.
- **Accounting integrations:** the audit log and the immutable sales/refund ledgers can be exported or streamed.
