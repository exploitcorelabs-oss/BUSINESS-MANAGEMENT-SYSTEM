-- From sales system to business platform: business profile and modules, permissions, locations with their own
-- stock, batches, double-entry accounting, quotations and orders, supplier invoices, CRM and staff.

-- ---------------------------------------------------------------- Numbering
-- One row per business and document type. Taken late in a transaction, so it never deadlocks with product locks.
CREATE TABLE counters (
    business_id BIGINT      NOT NULL REFERENCES businesses (id),
    name        VARCHAR(30) NOT NULL,
    next_value  BIGINT      NOT NULL DEFAULT 1,
    PRIMARY KEY (business_id, name)
);

-- ---------------------------------------------------------------- Business profile
ALTER TABLE businesses
    ADD COLUMN business_type        VARCHAR(30) NOT NULL DEFAULT 'RETAIL',
    ADD COLUMN business_size        VARCHAR(20) NOT NULL DEFAULT 'SMALL',
    ADD COLUMN email                VARCHAR(254),
    ADD COLUMN logo                 TEXT,
    ADD COLUMN modules              VARCHAR(300) NOT NULL
        DEFAULT 'POS,INVOICING,INVENTORY,PURCHASING,CRM,EXPENSES,ACCOUNTING,HR,BRANCHES',
    ADD COLUMN payment_methods      VARCHAR(100) NOT NULL DEFAULT 'CASH,CARD,MOBILE_MONEY',
    ADD COLUMN receipt_show_logo    BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN receipt_show_tax     BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN invoice_terms_days   INTEGER NOT NULL DEFAULT 30 CHECK (invoice_terms_days BETWEEN 0 AND 365),
    -- Businesses that already exist skip onboarding; new ones start with it.
    ADD COLUMN onboarding_completed BOOLEAN NOT NULL DEFAULT TRUE,
    -- FALSE until past transactions have been posted to the ledger (LedgerBackfill does it on start).
    ADD COLUMN ledger_ready         BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------------------------------------------------------------- Locations
CREATE TABLE branches (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    name        VARCHAR(120) NOT NULL,
    code        VARCHAR(12)  NOT NULL,
    type        VARCHAR(12)  NOT NULL DEFAULT 'STORE' CHECK (type IN ('STORE', 'WAREHOUSE')),
    address     VARCHAR(300),
    phone       VARCHAR(50),
    is_default  BOOLEAN      NOT NULL DEFAULT FALSE,
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ux_branches_code UNIQUE (business_id, code)
);
CREATE UNIQUE INDEX ux_branches_default ON branches (business_id) WHERE is_default;
INSERT INTO branches (business_id, name, code, address, phone, is_default)
SELECT id, 'Main branch', 'MAIN', address, phone, TRUE FROM businesses;

ALTER TABLE sales           ADD COLUMN branch_id BIGINT REFERENCES branches (id);
ALTER TABLE stock_movements ADD COLUMN branch_id BIGINT REFERENCES branches (id);
ALTER TABLE expenses        ADD COLUMN branch_id BIGINT REFERENCES branches (id);
ALTER TABLE purchase_orders ADD COLUMN branch_id BIGINT REFERENCES branches (id);
ALTER TABLE cash_shifts     ADD COLUMN branch_id BIGINT REFERENCES branches (id);
UPDATE sales t           SET branch_id = b.id FROM branches b WHERE b.business_id = t.business_id;
UPDATE stock_movements t SET branch_id = b.id FROM branches b WHERE b.business_id = t.business_id;
UPDATE expenses t        SET branch_id = b.id FROM branches b WHERE b.business_id = t.business_id;
UPDATE purchase_orders t SET branch_id = b.id FROM branches b WHERE b.business_id = t.business_id;
UPDATE cash_shifts t     SET branch_id = b.id FROM branches b WHERE b.business_id = t.business_id;
ALTER TABLE sales           ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE stock_movements ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE expenses        ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE purchase_orders ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE cash_shifts     ALTER COLUMN branch_id SET NOT NULL;
CREATE INDEX ix_sales_branch ON sales (branch_id, created_at DESC);

-- ---------------------------------------------------------------- Users, permissions, account security
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users
    ADD CONSTRAINT users_role_check
        CHECK (role IN ('OWNER', 'MANAGER', 'CASHIER', 'SALESPERSON', 'STOCK_KEEPER', 'ACCOUNTANT')),
    ADD COLUMN username           VARCHAR(40),
    -- NULL: may work in every branch. Set: sees and records only this branch.
    ADD COLUMN branch_id          BIGINT REFERENCES branches (id),
    ADD COLUMN email_verified_at  TIMESTAMPTZ,
    ADD COLUMN totp_secret        VARCHAR(64),
    ADD COLUMN totp_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN totp_last_step     BIGINT  NOT NULL DEFAULT 0,
    ADD COLUMN recovery_codes     TEXT,
    -- Tokens issued before this moment are refused; moved forward when the password changes.
    ADD COLUMN tokens_valid_from  TIMESTAMPTZ,
    ADD COLUMN muted_notifications VARCHAR(300) NOT NULL DEFAULT '';
CREATE UNIQUE INDEX ux_users_username ON users (lower(username)) WHERE username IS NOT NULL;

CREATE TABLE role_permissions (
    business_id BIGINT      NOT NULL REFERENCES businesses (id),
    role        VARCHAR(20) NOT NULL,
    permissions TEXT        NOT NULL,
    PRIMARY KEY (business_id, role)
);

CREATE TABLE auth_tokens (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users (id),
    purpose    VARCHAR(20) NOT NULL CHECK (purpose IN ('RESET_PASSWORD', 'VERIFY_EMAIL')),
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_auth_tokens_user ON auth_tokens (user_id, purpose);

CREATE TABLE notification_reads (
    user_id BIGINT       NOT NULL REFERENCES users (id),
    key     VARCHAR(120) NOT NULL,
    read_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

-- ---------------------------------------------------------------- Products and stock
CREATE TABLE product_families (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    name        VARCHAR(200) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
ALTER TABLE products
    ADD COLUMN sku           VARCHAR(64),
    ADD COLUMN unit          VARCHAR(20) NOT NULL DEFAULT 'pcs',
    ADD COLUMN description   VARCHAR(1000),
    -- FALSE for services: they are sold but never counted.
    ADD COLUMN track_stock   BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN track_batches BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN family_id     BIGINT REFERENCES product_families (id),
    ADD COLUMN variant_label VARCHAR(100);
CREATE UNIQUE INDEX ux_products_business_sku ON products (business_id, lower(sku)) WHERE sku IS NOT NULL;

-- products.stock_quantity is the total; this is where it is. Both change together, in InventoryService only.
CREATE TABLE branch_stock (
    branch_id  BIGINT  NOT NULL REFERENCES branches (id),
    product_id BIGINT  NOT NULL REFERENCES products (id),
    quantity   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (branch_id, product_id)
);
CREATE INDEX ix_branch_stock_product ON branch_stock (product_id);
INSERT INTO branch_stock (branch_id, product_id, quantity)
SELECT b.id, p.id, p.stock_quantity FROM products p JOIN branches b ON b.business_id = p.business_id;

-- A batch is a lot with an optional expiry date. Sales use the batch that expires first. Stock received without
-- a batch simply has no row here.
CREATE TABLE stock_batches (
    id                 BIGSERIAL PRIMARY KEY,
    business_id        BIGINT      NOT NULL REFERENCES businesses (id),
    branch_id          BIGINT      NOT NULL REFERENCES branches (id),
    product_id         BIGINT      NOT NULL REFERENCES products (id),
    batch_number       VARCHAR(60) NOT NULL,
    expiry_date        DATE,
    quantity_received  INTEGER     NOT NULL CHECK (quantity_received > 0),
    quantity_remaining INTEGER     NOT NULL CHECK (quantity_remaining >= 0),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_stock_batches_open ON stock_batches (business_id, branch_id, product_id, expiry_date) WHERE quantity_remaining > 0;

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_type_check;
ALTER TABLE stock_movements
    ADD CONSTRAINT stock_movements_type_check CHECK (type IN
        ('INITIAL', 'SALE', 'REFUND', 'RECEIVE', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'PURCHASE_RETURN')),
    ADD COLUMN unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0;
UPDATE stock_movements m SET unit_cost = COALESCE(
    (SELECT i.cost_price FROM sale_items i WHERE m.type = 'SALE' AND i.sale_id = m.sale_id AND i.product_id = m.product_id LIMIT 1),
    p.cost_price, 0) FROM products p WHERE p.id = m.product_id;

CREATE TABLE stock_transfers (
    id              BIGSERIAL PRIMARY KEY,
    business_id     BIGINT      NOT NULL REFERENCES businesses (id),
    transfer_number VARCHAR(30) NOT NULL,
    from_branch_id  BIGINT      NOT NULL REFERENCES branches (id),
    to_branch_id    BIGINT      NOT NULL REFERENCES branches (id),
    status          VARCHAR(12) NOT NULL CHECK (status IN ('IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
    note            VARCHAR(500),
    sent_by         BIGINT      NOT NULL REFERENCES users (id),
    closed_by       BIGINT      REFERENCES users (id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at       TIMESTAMPTZ,
    CHECK (from_branch_id <> to_branch_id),
    UNIQUE (business_id, transfer_number)
);
CREATE TABLE stock_transfer_items (
    id          BIGSERIAL PRIMARY KEY,
    transfer_id BIGINT        NOT NULL REFERENCES stock_transfers (id),
    product_id  BIGINT        NOT NULL REFERENCES products (id),
    quantity    INTEGER       NOT NULL CHECK (quantity > 0),
    unit_cost   NUMERIC(14,2) NOT NULL,
    -- Batches that left with the goods, so they arrive with the same expiry dates.
    batches     TEXT
);
CREATE INDEX ix_transfer_items ON stock_transfer_items (transfer_id);

-- ---------------------------------------------------------------- Accounting
CREATE TABLE accounts (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    code        VARCHAR(12)  NOT NULL,
    name        VARCHAR(120) NOT NULL,
    type        VARCHAR(10)  NOT NULL CHECK (type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')),
    -- Accounts the system posts to by itself; they cannot be archived.
    system_key  VARCHAR(30),
    -- Cash, bank and mobile money accounts: money can be paid from and into them.
    is_money    BOOLEAN      NOT NULL DEFAULT FALSE,
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (business_id, code)
);
CREATE UNIQUE INDEX ux_accounts_system ON accounts (business_id, system_key) WHERE system_key IS NOT NULL;

CREATE TABLE reconciliations (
    id                BIGSERIAL PRIMARY KEY,
    business_id       BIGINT        NOT NULL REFERENCES businesses (id),
    account_id        BIGINT        NOT NULL REFERENCES accounts (id),
    statement_date    DATE          NOT NULL,
    statement_balance NUMERIC(14,2) NOT NULL,
    line_count        INTEGER       NOT NULL,
    user_id           BIGINT        NOT NULL REFERENCES users (id),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE journal_entries (
    id           BIGSERIAL PRIMARY KEY,
    business_id  BIGINT       NOT NULL REFERENCES businesses (id),
    entry_number VARCHAR(30)  NOT NULL,
    entry_date   DATE         NOT NULL,
    branch_id    BIGINT       NOT NULL REFERENCES branches (id),
    source_type  VARCHAR(30)  NOT NULL,
    source_id    BIGINT,
    memo         VARCHAR(500),
    user_id      BIGINT       REFERENCES users (id),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (business_id, entry_number)
);
-- A transaction is posted once.
CREATE UNIQUE INDEX ux_journal_source ON journal_entries (business_id, source_type, source_id) WHERE source_id IS NOT NULL;
CREATE INDEX ix_journal_date ON journal_entries (business_id, entry_date);

CREATE TABLE journal_lines (
    id                BIGSERIAL PRIMARY KEY,
    entry_id          BIGINT        NOT NULL REFERENCES journal_entries (id),
    account_id        BIGINT        NOT NULL REFERENCES accounts (id),
    debit             NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit            NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
    reconciliation_id BIGINT        REFERENCES reconciliations (id),
    CHECK ((debit = 0) <> (credit = 0))
);
CREATE INDEX ix_journal_lines_entry ON journal_lines (entry_id);
CREATE INDEX ix_journal_lines_account ON journal_lines (account_id);

-- Checked at commit: debits equal credits in every entry.
CREATE FUNCTION check_journal_balanced() RETURNS trigger AS $$
DECLARE diff NUMERIC;
BEGIN
    SELECT COALESCE(SUM(debit - credit), 0) INTO diff FROM journal_lines WHERE entry_id = NEW.entry_id;
    IF diff <> 0 THEN
        RAISE EXCEPTION 'Journal entry % does not balance (difference %)', NEW.entry_id, diff;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER trg_journal_balanced AFTER INSERT ON journal_lines
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();

-- Posted entries are never edited: only the reconciliation mark on a line may change.
CREATE FUNCTION prevent_journal_edit() RETURNS trigger AS $$
BEGIN
    IF NEW.entry_id <> OLD.entry_id OR NEW.account_id <> OLD.account_id OR NEW.debit <> OLD.debit OR NEW.credit <> OLD.credit THEN
        RAISE EXCEPTION 'Posted journal lines cannot be changed';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_journal_lines_no_edit BEFORE UPDATE ON journal_lines FOR EACH ROW EXECUTE FUNCTION prevent_journal_edit();
CREATE TRIGGER trg_journal_entries_no_delete BEFORE DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_journal_lines_no_delete BEFORE DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION prevent_delete();

-- ---------------------------------------------------------------- Quotations, orders, invoices
-- An invoice is a sale on credit with a due date, so it lives in sales.
ALTER TABLE sales
    ADD COLUMN kind     VARCHAR(10) NOT NULL DEFAULT 'COUNTER' CHECK (kind IN ('COUNTER', 'INVOICE')),
    ADD COLUMN due_date DATE;

CREATE TABLE sales_documents (
    id              BIGSERIAL PRIMARY KEY,
    business_id     BIGINT        NOT NULL REFERENCES businesses (id),
    branch_id       BIGINT        NOT NULL REFERENCES branches (id),
    type            VARCHAR(10)   NOT NULL CHECK (type IN ('QUOTE', 'ORDER')),
    number          VARCHAR(30)   NOT NULL,
    customer_id     BIGINT        NOT NULL REFERENCES customers (id),
    status          VARCHAR(12)   NOT NULL CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'CONFIRMED', 'CONVERTED', 'CANCELLED')),
    issue_date      DATE          NOT NULL,
    -- Quotation: valid until. Order: promised delivery.
    due_date        DATE,
    subtotal        NUMERIC(14,2) NOT NULL,
    discount_total  NUMERIC(14,2) NOT NULL,
    tax_total       NUMERIC(14,2) NOT NULL,
    total           NUMERIC(14,2) NOT NULL,
    note            VARCHAR(1000),
    -- What it became.
    order_id        BIGINT        REFERENCES sales_documents (id),
    sale_id         BIGINT        REFERENCES sales (id),
    user_id         BIGINT        NOT NULL REFERENCES users (id),
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (business_id, number)
);
CREATE INDEX ix_sales_documents ON sales_documents (business_id, type, created_at DESC);
CREATE TABLE sales_document_items (
    id              BIGSERIAL PRIMARY KEY,
    document_id     BIGINT        NOT NULL REFERENCES sales_documents (id) ON DELETE CASCADE,
    product_id      BIGINT        NOT NULL REFERENCES products (id),
    product_name    VARCHAR(200)  NOT NULL,
    quantity        INTEGER       NOT NULL CHECK (quantity > 0),
    unit_price      NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
    discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_rate        NUMERIC(6,3)  NOT NULL,
    tax_amount      NUMERIC(14,2) NOT NULL,
    line_total      NUMERIC(14,2) NOT NULL
);
CREATE INDEX ix_sales_document_items ON sales_document_items (document_id);

-- ---------------------------------------------------------------- Goods received, supplier invoices, returns
ALTER TABLE suppliers
    ADD COLUMN balance      NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN payment_days INTEGER NOT NULL DEFAULT 30 CHECK (payment_days BETWEEN 0 AND 365);

CREATE TABLE goods_receipts (
    id                BIGSERIAL PRIMARY KEY,
    business_id       BIGINT        NOT NULL REFERENCES businesses (id),
    receipt_number    VARCHAR(30)   NOT NULL,
    purchase_order_id BIGINT        NOT NULL REFERENCES purchase_orders (id),
    supplier_id       BIGINT        NOT NULL REFERENCES suppliers (id),
    branch_id         BIGINT        NOT NULL REFERENCES branches (id),
    total_cost        NUMERIC(14,2) NOT NULL,
    items             TEXT          NOT NULL,
    user_id           BIGINT        NOT NULL REFERENCES users (id),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (business_id, receipt_number)
);

CREATE TABLE supplier_bills (
    id                BIGSERIAL PRIMARY KEY,
    business_id       BIGINT        NOT NULL REFERENCES businesses (id),
    branch_id         BIGINT        NOT NULL REFERENCES branches (id),
    bill_number       VARCHAR(30)   NOT NULL,
    supplier_id       BIGINT        NOT NULL REFERENCES suppliers (id),
    supplier_ref      VARCHAR(100),
    purchase_order_id BIGINT        REFERENCES purchase_orders (id),
    -- NULL: the invoice is for goods taken into stock. Otherwise the expense account it belongs to.
    account_id        BIGINT        REFERENCES accounts (id),
    bill_date         DATE          NOT NULL,
    due_date          DATE          NOT NULL,
    net_amount        NUMERIC(14,2) NOT NULL CHECK (net_amount >= 0),
    tax_amount        NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total             NUMERIC(14,2) NOT NULL CHECK (total > 0),
    note              VARCHAR(500),
    voided            BOOLEAN       NOT NULL DEFAULT FALSE,
    void_reason       VARCHAR(500),
    user_id           BIGINT        NOT NULL REFERENCES users (id),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (business_id, bill_number)
);
CREATE INDEX ix_supplier_bills ON supplier_bills (business_id, bill_date DESC);

CREATE TABLE purchase_returns (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT        NOT NULL REFERENCES businesses (id),
    branch_id     BIGINT        NOT NULL REFERENCES branches (id),
    return_number VARCHAR(30)   NOT NULL,
    supplier_id   BIGINT        NOT NULL REFERENCES suppliers (id),
    reason        VARCHAR(500)  NOT NULL,
    total         NUMERIC(14,2) NOT NULL,
    items         TEXT          NOT NULL,
    user_id       BIGINT        NOT NULL REFERENCES users (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (business_id, return_number)
);

-- What we owe each supplier; the balance on suppliers only changes together with a row here.
CREATE TABLE supplier_ledger (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT        NOT NULL REFERENCES businesses (id),
    branch_id     BIGINT        NOT NULL REFERENCES branches (id),
    supplier_id   BIGINT        NOT NULL REFERENCES suppliers (id),
    type          VARCHAR(12)   NOT NULL CHECK (type IN ('BILL', 'PAYMENT', 'RETURN', 'BILL_VOID')),
    amount        NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
    balance_after NUMERIC(14,2) NOT NULL,
    account_id    BIGINT        REFERENCES accounts (id),
    reference     VARCHAR(100),
    note          VARCHAR(500),
    bill_id       BIGINT        REFERENCES supplier_bills (id),
    return_id     BIGINT        REFERENCES purchase_returns (id),
    user_id       BIGINT        NOT NULL REFERENCES users (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX ix_supplier_ledger ON supplier_ledger (business_id, supplier_id, created_at, id);

-- What is still unpaid, invoice by invoice. A refund to the account lowers its own sale; payments settle the oldest
-- debts first.
CREATE VIEW open_receivables AS
WITH debts AS (
    SELECT business_id, customer_id, sale_id, min(id) AS ledger_id, min(created_at) AS created_at, sum(amount) AS amount
    FROM customer_ledger WHERE type IN ('CREDIT_SALE', 'REFUND', 'OPENING') GROUP BY business_id, customer_id, sale_id
), credits AS (
    SELECT customer_id, sum(amount) AS amount FROM (
        SELECT customer_id, -amount AS amount FROM customer_ledger WHERE type = 'PAYMENT'
        UNION ALL SELECT customer_id, -amount FROM debts WHERE amount < 0) c GROUP BY customer_id
), running AS (
    SELECT d.*, sum(amount) OVER (PARTITION BY customer_id ORDER BY created_at, ledger_id) AS up_to_here FROM debts d WHERE amount > 0
)
SELECT r.business_id, r.customer_id, r.sale_id, r.ledger_id, r.created_at, r.amount,
       LEAST(r.amount, GREATEST(r.up_to_here - COALESCE(c.amount, 0), 0)) AS open_amount
FROM running r LEFT JOIN credits c ON c.customer_id = r.customer_id;

-- Every line sold (positive, on the day of the sale) and returned (negative, on the day of the refund). Reports add
-- these up, so returns always count in the period they happened in.
CREATE VIEW sale_lines AS
SELECT s.business_id, s.branch_id, s.id AS sale_id, s.cashier_id, s.customer_id, s.created_at, i.product_id, i.category,
       i.tax_rate, i.quantity, i.line_total AS amount, i.tax_amount, i.quantity * COALESCE(i.cost_price, 0) AS cost, FALSE AS returned
FROM sale_items i JOIN sales s ON s.id = i.sale_id
UNION ALL
SELECT s.business_id, s.branch_id, s.id, s.cashier_id, s.customer_id, r.created_at, i.product_id, i.category,
       i.tax_rate, -ri.quantity, -ri.amount, -ri.tax_amount,
       CASE WHEN ri.restocked THEN -ri.quantity * COALESCE(i.cost_price, 0) ELSE 0 END, TRUE
FROM refund_items ri JOIN refunds r ON r.id = ri.refund_id JOIN sale_items i ON i.id = ri.sale_item_id JOIN sales s ON s.id = r.sale_id;

CREATE VIEW open_bills AS
WITH debts AS (
    SELECT business_id, supplier_id, bill_id, min(id) AS ledger_id, sum(amount) AS amount
    FROM supplier_ledger WHERE bill_id IS NOT NULL GROUP BY business_id, supplier_id, bill_id
), credits AS (
    SELECT supplier_id, -sum(amount) AS amount FROM supplier_ledger WHERE bill_id IS NULL GROUP BY supplier_id
), running AS (
    SELECT d.*, sum(amount) OVER (PARTITION BY supplier_id ORDER BY ledger_id) AS up_to_here FROM debts d WHERE amount > 0
)
SELECT r.business_id, r.supplier_id, r.bill_id, r.amount,
       LEAST(r.amount, GREATEST(r.up_to_here - COALESCE(c.amount, 0), 0)) AS open_amount
FROM running r LEFT JOIN credits c ON c.supplier_id = r.supplier_id;

-- Bank transfers, mostly for invoices; and what customers owed before the business started here.
ALTER TABLE sale_payments DROP CONSTRAINT sale_payments_method_check,
    ADD CONSTRAINT sale_payments_method_check CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY', 'BANK', 'CREDIT'));
ALTER TABLE refunds DROP CONSTRAINT refunds_method_check,
    ADD CONSTRAINT refunds_method_check CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY', 'BANK', 'CREDIT'));
ALTER TABLE customer_ledger DROP CONSTRAINT customer_ledger_method_check, DROP CONSTRAINT customer_ledger_type_check,
    ADD CONSTRAINT customer_ledger_method_check CHECK (method IS NULL OR method IN ('CASH', 'CARD', 'MOBILE_MONEY', 'BANK')),
    ADD CONSTRAINT customer_ledger_type_check CHECK (type IN ('CREDIT_SALE', 'PAYMENT', 'REFUND', 'OPENING'));

-- ---------------------------------------------------------------- CRM
ALTER TABLE customers
    ADD COLUMN company    VARCHAR(150),
    ADD COLUMN address    VARCHAR(300),
    ADD COLUMN tax_number VARCHAR(60),
    ADD COLUMN segment    VARCHAR(40);
CREATE TABLE customer_contacts (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    customer_id BIGINT       NOT NULL REFERENCES customers (id),
    name        VARCHAR(150) NOT NULL,
    job_title   VARCHAR(100),
    phone       VARCHAR(50),
    email       VARCHAR(254)
);
CREATE INDEX ix_customer_contacts ON customer_contacts (customer_id);
CREATE TABLE customer_activities (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT        NOT NULL REFERENCES businesses (id),
    customer_id BIGINT        NOT NULL REFERENCES customers (id),
    type        VARCHAR(12)   NOT NULL CHECK (type IN ('CALL', 'MESSAGE', 'EMAIL', 'MEETING', 'NOTE', 'TASK')),
    body        VARCHAR(1000) NOT NULL,
    -- Set for a follow-up that still has to be done.
    due_date    DATE,
    done_at     TIMESTAMPTZ,
    user_id     BIGINT        NOT NULL REFERENCES users (id),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX ix_customer_activities ON customer_activities (business_id, customer_id, created_at DESC);
CREATE INDEX ix_customer_followups ON customer_activities (business_id, due_date) WHERE due_date IS NOT NULL AND done_at IS NULL;

-- ---------------------------------------------------------------- Staff
CREATE TABLE departments (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    name        VARCHAR(100) NOT NULL
);
CREATE UNIQUE INDEX ux_departments ON departments (business_id, lower(name));
CREATE TABLE employees (
    id              BIGSERIAL PRIMARY KEY,
    business_id     BIGINT        NOT NULL REFERENCES businesses (id),
    employee_number VARCHAR(30)   NOT NULL,
    full_name       VARCHAR(150)  NOT NULL,
    phone           VARCHAR(50),
    email           VARCHAR(254),
    job_title       VARCHAR(100),
    department_id   BIGINT        REFERENCES departments (id),
    branch_id       BIGINT        REFERENCES branches (id),
    user_id         BIGINT        UNIQUE REFERENCES users (id),
    employment_type VARCHAR(12)   NOT NULL DEFAULT 'FULL_TIME' CHECK (employment_type IN ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'CASUAL')),
    hire_date       DATE,
    base_salary     NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
    leave_days      INTEGER       NOT NULL DEFAULT 21 CHECK (leave_days BETWEEN 0 AND 365),
    active          BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (business_id, employee_number)
);
CREATE TABLE attendance (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT      NOT NULL REFERENCES businesses (id),
    employee_id BIGINT      NOT NULL REFERENCES employees (id),
    work_date   DATE        NOT NULL,
    status      VARCHAR(10) NOT NULL CHECK (status IN ('PRESENT', 'LATE', 'ABSENT', 'LEAVE')),
    clock_in    TIMESTAMPTZ,
    clock_out   TIMESTAMPTZ,
    note        VARCHAR(300),
    recorded_by BIGINT      NOT NULL REFERENCES users (id),
    UNIQUE (employee_id, work_date)
);
CREATE INDEX ix_attendance_date ON attendance (business_id, work_date);
CREATE TABLE leave_requests (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT      NOT NULL REFERENCES businesses (id),
    employee_id BIGINT      NOT NULL REFERENCES employees (id),
    type        VARCHAR(12) NOT NULL CHECK (type IN ('ANNUAL', 'SICK', 'PARENTAL', 'UNPAID', 'OTHER')),
    from_date   DATE        NOT NULL,
    to_date     DATE        NOT NULL,
    days        INTEGER     NOT NULL CHECK (days > 0),
    reason      VARCHAR(500),
    status      VARCHAR(10) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    decided_by  BIGINT      REFERENCES users (id),
    decided_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (to_date >= from_date)
);
CREATE INDEX ix_leave_requests ON leave_requests (business_id, status);
CREATE TABLE payroll_runs (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT        NOT NULL REFERENCES businesses (id),
    -- First day of the month being paid.
    period      DATE          NOT NULL,
    status      VARCHAR(8)    NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PAID')),
    account_id  BIGINT        REFERENCES accounts (id),
    paid_at     TIMESTAMPTZ,
    created_by  BIGINT        NOT NULL REFERENCES users (id),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (business_id, period)
);
CREATE TABLE payslips (
    id          BIGSERIAL PRIMARY KEY,
    run_id      BIGINT        NOT NULL REFERENCES payroll_runs (id) ON DELETE CASCADE,
    employee_id BIGINT        NOT NULL REFERENCES employees (id),
    base        NUMERIC(14,2) NOT NULL CHECK (base >= 0),
    allowances  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
    deductions  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
    net         NUMERIC(14,2) NOT NULL CHECK (net >= 0),
    note        VARCHAR(300),
    UNIQUE (run_id, employee_id)
);

CREATE TRIGGER trg_stock_transfers_no_delete BEFORE DELETE ON stock_transfers FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_goods_receipts_no_delete BEFORE DELETE ON goods_receipts FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_supplier_bills_no_delete BEFORE DELETE ON supplier_bills FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_purchase_returns_no_delete BEFORE DELETE ON purchase_returns FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_supplier_ledger_no_delete BEFORE DELETE ON supplier_ledger FOR EACH ROW EXECUTE FUNCTION prevent_delete();
