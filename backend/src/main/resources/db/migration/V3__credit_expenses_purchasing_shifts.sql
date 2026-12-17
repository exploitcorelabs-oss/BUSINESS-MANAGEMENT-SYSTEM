-- Credit sales (customer accounts), expenses, suppliers and purchase orders, and cash drawer shifts.

-- Credit: a sale can be paid partly or fully "on account" by a known customer.
ALTER TABLE sale_payments DROP CONSTRAINT sale_payments_method_check;
ALTER TABLE sale_payments ADD CONSTRAINT sale_payments_method_check
    CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY', 'CREDIT'));
ALTER TABLE refunds DROP CONSTRAINT refunds_method_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_method_check
    CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY', 'CREDIT'));

-- credit_limit NULL means the customer cannot buy on credit. balance is what the customer owes (negative: the
-- business owes the customer). balance is only changed together with a customer_ledger row.
ALTER TABLE customers ADD COLUMN credit_limit NUMERIC(14,2) CHECK (credit_limit IS NULL OR credit_limit >= 0);
ALTER TABLE customers ADD COLUMN balance NUMERIC(14,2) NOT NULL DEFAULT 0;
CREATE INDEX ix_customers_business_balance ON customers (business_id) WHERE balance <> 0;

CREATE TABLE customer_ledger (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT        NOT NULL REFERENCES businesses (id),
    customer_id   BIGINT        NOT NULL REFERENCES customers (id),
    type          VARCHAR(20)   NOT NULL CHECK (type IN ('CREDIT_SALE', 'PAYMENT', 'REFUND')),
    -- Positive adds to what the customer owes, negative reduces it.
    amount        NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
    balance_after NUMERIC(14,2) NOT NULL,
    method        VARCHAR(20)   CHECK (method IS NULL OR method IN ('CASH', 'CARD', 'MOBILE_MONEY')),
    reference     VARCHAR(100),
    note          VARCHAR(500),
    sale_id       BIGINT        REFERENCES sales (id),
    refund_id     BIGINT        REFERENCES refunds (id),
    user_id       BIGINT        NOT NULL REFERENCES users (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX ix_customer_ledger_customer ON customer_ledger (business_id, customer_id, created_at, id);
CREATE INDEX ix_customer_ledger_business ON customer_ledger (business_id, created_at);

-- Expenses. Never deleted: a mistake is voided with a reason.
CREATE TABLE expenses (
    id           BIGSERIAL PRIMARY KEY,
    business_id  BIGINT        NOT NULL REFERENCES businesses (id),
    expense_date DATE          NOT NULL,
    category     VARCHAR(60)   NOT NULL,
    description  VARCHAR(300),
    amount       NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    method       VARCHAR(20)   NOT NULL CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY', 'BANK')),
    reference    VARCHAR(100),
    paid_to      VARCHAR(150),
    user_id      BIGINT        NOT NULL REFERENCES users (id),
    voided       BOOLEAN       NOT NULL DEFAULT FALSE,
    void_reason  VARCHAR(500),
    voided_by    BIGINT        REFERENCES users (id),
    voided_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX ix_expenses_business_date ON expenses (business_id, expense_date DESC, id DESC);

-- Suppliers and purchase orders.
ALTER TABLE businesses ADD COLUMN next_po_number BIGINT NOT NULL DEFAULT 1;
ALTER TABLE businesses ADD COLUMN require_open_shift BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE suppliers (
    id             BIGSERIAL PRIMARY KEY,
    business_id    BIGINT       NOT NULL REFERENCES businesses (id),
    name           VARCHAR(150) NOT NULL,
    contact_person VARCHAR(150),
    phone          VARCHAR(50),
    email          VARCHAR(254),
    address        VARCHAR(300),
    notes          VARCHAR(500),
    active         BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_suppliers_business_name ON suppliers (business_id, lower(name));

CREATE TABLE purchase_orders (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT        NOT NULL REFERENCES businesses (id),
    po_number     VARCHAR(30)   NOT NULL,
    supplier_id   BIGINT        NOT NULL REFERENCES suppliers (id),
    status        VARCHAR(20)   NOT NULL CHECK (status IN ('ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
    expected_date DATE,
    note          VARCHAR(500),
    total_cost    NUMERIC(14,2) NOT NULL DEFAULT 0,
    created_by    BIGINT        NOT NULL REFERENCES users (id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT ux_purchase_orders_number UNIQUE (business_id, po_number)
);
CREATE INDEX ix_purchase_orders_business ON purchase_orders (business_id, created_at DESC);

CREATE TABLE purchase_order_items (
    id                BIGSERIAL PRIMARY KEY,
    purchase_order_id BIGINT        NOT NULL REFERENCES purchase_orders (id),
    product_id        BIGINT        NOT NULL REFERENCES products (id),
    product_name      VARCHAR(200)  NOT NULL,
    quantity_ordered  INTEGER       NOT NULL CHECK (quantity_ordered > 0),
    quantity_received INTEGER       NOT NULL DEFAULT 0 CHECK (quantity_received >= 0 AND quantity_received <= quantity_ordered),
    unit_cost         NUMERIC(14,2) NOT NULL CHECK (unit_cost >= 0)
);
CREATE INDEX ix_po_items_order ON purchase_order_items (purchase_order_id);

-- Cash drawer shifts: one open shift per user at a time.
CREATE TABLE cash_shifts (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT        NOT NULL REFERENCES businesses (id),
    user_id       BIGINT        NOT NULL REFERENCES users (id),
    status        VARCHAR(10)   NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
    opening_float NUMERIC(14,2) NOT NULL CHECK (opening_float >= 0),
    opened_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
    closed_at     TIMESTAMPTZ,
    expected_cash NUMERIC(14,2),
    counted_cash  NUMERIC(14,2) CHECK (counted_cash IS NULL OR counted_cash >= 0),
    variance      NUMERIC(14,2),
    closing_note  VARCHAR(500),
    closed_by     BIGINT        REFERENCES users (id)
);
CREATE UNIQUE INDEX ux_cash_shifts_open ON cash_shifts (user_id) WHERE status = 'OPEN';
CREATE INDEX ix_cash_shifts_business ON cash_shifts (business_id, opened_at DESC);

CREATE TABLE shift_cash_movements (
    id         BIGSERIAL PRIMARY KEY,
    shift_id   BIGINT        NOT NULL REFERENCES cash_shifts (id),
    type       VARCHAR(10)   NOT NULL CHECK (type IN ('PAY_IN', 'PAY_OUT')),
    amount     NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    reason     VARCHAR(300)  NOT NULL,
    user_id    BIGINT        NOT NULL REFERENCES users (id),
    created_at TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX ix_shift_cash_movements_shift ON shift_cash_movements (shift_id);

CREATE TRIGGER trg_customer_ledger_no_delete BEFORE DELETE ON customer_ledger FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_expenses_no_delete BEFORE DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_purchase_orders_no_delete BEFORE DELETE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_purchase_order_items_no_delete BEFORE DELETE ON purchase_order_items FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_cash_shifts_no_delete BEFORE DELETE ON cash_shifts FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_shift_cash_movements_no_delete BEFORE DELETE ON shift_cash_movements FOR EACH ROW EXECUTE FUNCTION prevent_delete();
