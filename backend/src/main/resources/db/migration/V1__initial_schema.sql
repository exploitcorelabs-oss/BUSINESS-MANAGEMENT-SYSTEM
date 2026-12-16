-- Initial schema for the business management and sales system.
-- Every business-owned table carries business_id so data stays isolated per business.
-- Money is NUMERIC(14,2); stock quantities are whole units (INTEGER).

CREATE TABLE businesses (
    id                   BIGSERIAL PRIMARY KEY,
    name                 VARCHAR(200) NOT NULL,
    currency             VARCHAR(3)   NOT NULL,
    timezone             VARCHAR(64)  NOT NULL,
    prices_include_tax   BOOLEAN      NOT NULL DEFAULT FALSE,
    default_tax_rate     NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (default_tax_rate >= 0 AND default_tax_rate <= 100),
    tax_label            VARCHAR(30)  NOT NULL DEFAULT 'Tax',
    tax_number           VARCHAR(60),
    allow_negative_stock BOOLEAN      NOT NULL DEFAULT FALSE,
    discounts_enabled    BOOLEAN      NOT NULL DEFAULT TRUE,
    receipt_prefix       VARCHAR(10)  NOT NULL DEFAULT 'R',
    next_receipt_number  BIGINT       NOT NULL DEFAULT 1,
    next_refund_number   BIGINT       NOT NULL DEFAULT 1,
    address              VARCHAR(300),
    phone                VARCHAR(50),
    receipt_footer       VARCHAR(300),
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT       NOT NULL REFERENCES businesses (id),
    email         VARCHAR(254) NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    full_name     VARCHAR(150) NOT NULL,
    role          VARCHAR(20)  NOT NULL CHECK (role IN ('OWNER', 'MANAGER', 'CASHIER')),
    active        BOOLEAN      NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_email ON users (lower(email));
CREATE INDEX ix_users_business ON users (business_id);

CREATE TABLE products (
    id                  BIGSERIAL PRIMARY KEY,
    business_id         BIGINT        NOT NULL REFERENCES businesses (id),
    name                VARCHAR(200)  NOT NULL,
    barcode             VARCHAR(64),
    category            VARCHAR(100),
    selling_price       NUMERIC(14,2) NOT NULL CHECK (selling_price >= 0),
    cost_price          NUMERIC(14,2) CHECK (cost_price IS NULL OR cost_price >= 0),
    stock_quantity      INTEGER       NOT NULL DEFAULT 0,
    low_stock_threshold INTEGER       NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
    tax_rate            NUMERIC(6,3)  NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
    active              BOOLEAN       NOT NULL DEFAULT TRUE,
    version             BIGINT        NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);
-- Barcodes are unique per business, archived products included.
CREATE UNIQUE INDEX ux_products_business_barcode ON products (business_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX ix_products_business_name ON products (business_id, lower(name));

CREATE TABLE customers (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    name        VARCHAR(150) NOT NULL,
    phone       VARCHAR(50),
    email       VARCHAR(254),
    notes       VARCHAR(500),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_customers_business_name ON customers (business_id, lower(name));

CREATE TABLE sales (
    id                BIGSERIAL PRIMARY KEY,
    business_id       BIGINT        NOT NULL REFERENCES businesses (id),
    receipt_number    VARCHAR(30)   NOT NULL,
    client_request_id UUID          NOT NULL,
    cashier_id        BIGINT        NOT NULL REFERENCES users (id),
    customer_id       BIGINT        REFERENCES customers (id),
    status            VARCHAR(20)   NOT NULL CHECK (status IN ('COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED')),
    subtotal          NUMERIC(14,2) NOT NULL,
    discount_total    NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_total         NUMERIC(14,2) NOT NULL DEFAULT 0,
    total             NUMERIC(14,2) NOT NULL CHECK (total >= 0),
    amount_paid       NUMERIC(14,2) NOT NULL,
    amount_tendered   NUMERIC(14,2) NOT NULL,
    change_due        NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (change_due >= 0),
    refunded_total    NUMERIC(14,2) NOT NULL DEFAULT 0,
    prices_include_tax BOOLEAN      NOT NULL,
    note              VARCHAR(500),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT ux_sales_receipt UNIQUE (business_id, receipt_number),
    CONSTRAINT ux_sales_client_request UNIQUE (business_id, client_request_id),
    CONSTRAINT ck_sales_paid CHECK (amount_paid >= total)
);
CREATE INDEX ix_sales_business_created ON sales (business_id, created_at DESC);
CREATE INDEX ix_sales_cashier ON sales (cashier_id);
CREATE INDEX ix_sales_customer ON sales (customer_id);

CREATE TABLE sale_items (
    id                BIGSERIAL PRIMARY KEY,
    sale_id           BIGINT        NOT NULL REFERENCES sales (id),
    line_no           INTEGER       NOT NULL,
    product_id        BIGINT        NOT NULL REFERENCES products (id),
    product_name      VARCHAR(200)  NOT NULL,
    barcode           VARCHAR(64),
    category          VARCHAR(100),
    unit_price        NUMERIC(14,2) NOT NULL,
    cost_price        NUMERIC(14,2),
    quantity          INTEGER       NOT NULL CHECK (quantity > 0),
    discount_amount   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_rate          NUMERIC(6,3)  NOT NULL,
    tax_amount        NUMERIC(14,2) NOT NULL,
    line_total        NUMERIC(14,2) NOT NULL,
    refunded_quantity INTEGER       NOT NULL DEFAULT 0 CHECK (refunded_quantity >= 0 AND refunded_quantity <= quantity)
);
CREATE INDEX ix_sale_items_sale ON sale_items (sale_id);
CREATE INDEX ix_sale_items_product ON sale_items (product_id);

CREATE TABLE sale_payments (
    id              BIGSERIAL PRIMARY KEY,
    sale_id         BIGINT        NOT NULL REFERENCES sales (id),
    method          VARCHAR(20)   NOT NULL CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY')),
    amount          NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    amount_tendered NUMERIC(14,2) NOT NULL,
    reference       VARCHAR(100),
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX ix_sale_payments_sale ON sale_payments (sale_id);

CREATE TABLE refunds (
    id            BIGSERIAL PRIMARY KEY,
    business_id   BIGINT        NOT NULL REFERENCES businesses (id),
    sale_id       BIGINT        NOT NULL REFERENCES sales (id),
    refund_number VARCHAR(30)   NOT NULL,
    user_id       BIGINT        NOT NULL REFERENCES users (id),
    reason        VARCHAR(500)  NOT NULL,
    method        VARCHAR(20)   NOT NULL CHECK (method IN ('CASH', 'CARD', 'MOBILE_MONEY')),
    total         NUMERIC(14,2) NOT NULL CHECK (total >= 0),
    tax_total     NUMERIC(14,2) NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT ux_refunds_number UNIQUE (business_id, refund_number)
);
CREATE INDEX ix_refunds_business_created ON refunds (business_id, created_at DESC);
CREATE INDEX ix_refunds_sale ON refunds (sale_id);

CREATE TABLE refund_items (
    id           BIGSERIAL PRIMARY KEY,
    refund_id    BIGINT        NOT NULL REFERENCES refunds (id),
    sale_item_id BIGINT        NOT NULL REFERENCES sale_items (id),
    product_id   BIGINT        NOT NULL REFERENCES products (id),
    quantity     INTEGER       NOT NULL CHECK (quantity > 0),
    amount       NUMERIC(14,2) NOT NULL,
    tax_amount   NUMERIC(14,2) NOT NULL,
    restocked    BOOLEAN       NOT NULL
);
CREATE INDEX ix_refund_items_refund ON refund_items (refund_id);

CREATE TABLE stock_movements (
    id              BIGSERIAL PRIMARY KEY,
    business_id     BIGINT       NOT NULL REFERENCES businesses (id),
    product_id      BIGINT       NOT NULL REFERENCES products (id),
    quantity_change INTEGER      NOT NULL,
    quantity_after  INTEGER      NOT NULL,
    type            VARCHAR(20)  NOT NULL CHECK (type IN ('INITIAL', 'SALE', 'REFUND', 'RECEIVE', 'ADJUSTMENT')),
    reason          VARCHAR(500),
    user_id         BIGINT       NOT NULL REFERENCES users (id),
    sale_id         BIGINT       REFERENCES sales (id),
    refund_id       BIGINT       REFERENCES refunds (id),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_stock_movements_product ON stock_movements (business_id, product_id, created_at DESC);
CREATE INDEX ix_stock_movements_business ON stock_movements (business_id, created_at DESC);

CREATE TABLE audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    business_id BIGINT       NOT NULL REFERENCES businesses (id),
    user_id     BIGINT       REFERENCES users (id),
    action      VARCHAR(60)  NOT NULL,
    entity_type VARCHAR(40)  NOT NULL,
    entity_id   BIGINT,
    details     TEXT,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_business_created ON audit_logs (business_id, created_at DESC);

-- History tables are append-only: completed sales, refunds, payments, stock movements
-- and audit entries can never be deleted.
CREATE FUNCTION prevent_delete() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'Deleting rows from % is not allowed: history is permanent', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sales_no_delete BEFORE DELETE ON sales FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_sale_items_no_delete BEFORE DELETE ON sale_items FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_sale_payments_no_delete BEFORE DELETE ON sale_payments FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_refunds_no_delete BEFORE DELETE ON refunds FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_refund_items_no_delete BEFORE DELETE ON refund_items FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_stock_movements_no_delete BEFORE DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trg_audit_logs_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_delete();
