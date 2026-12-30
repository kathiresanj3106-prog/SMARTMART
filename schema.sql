-- SmartMart database schema (SQLite, no ORM).

CREATE TABLE IF NOT EXISTS users (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    username             TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name            TEXT NOT NULL,
    password_hash        TEXT NOT NULL,
    security_question    TEXT NOT NULL DEFAULT '',
    security_answer_hash TEXT NOT NULL DEFAULT '',
    role                 TEXT NOT NULL DEFAULT 'admin',
    created_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    name                TEXT NOT NULL,
    sku                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
    category            TEXT NOT NULL DEFAULT 'General',
    unit                TEXT NOT NULL DEFAULT 'pcs',
    price               REAL NOT NULL CHECK (price >= 0),
    cost                REAL NOT NULL DEFAULT 0 CHECK (cost >= 0),
    stock               INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    low_stock_threshold INTEGER NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no     TEXT NOT NULL UNIQUE,
    customer_name  TEXT NOT NULL DEFAULT 'Walk-in Customer',
    payment_method TEXT NOT NULL DEFAULT 'Cash',
    billing_mode   TEXT NOT NULL DEFAULT 'cash' CHECK (billing_mode IN ('cash', 'qr')),
    subtotal       REAL NOT NULL CHECK (subtotal >= 0),
    discount       REAL NOT NULL DEFAULT 0 CHECK (discount >= 0),
    total          REAL NOT NULL CHECK (total >= 0),
    created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id      INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id   INTEGER REFERENCES products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    quantity     INTEGER NOT NULL CHECK (quantity > 0),
    unit_price   REAL NOT NULL CHECK (unit_price >= 0),
    line_total   REAL NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX IF NOT EXISTS idx_products_stock ON products (stock, low_stock_threshold);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales (created_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product_id ON sale_items (product_id);
