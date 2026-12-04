CREATE TABLE IF NOT EXISTS stock (
    sku TEXT PRIMARY KEY,
    jersey TEXT NOT NULL,
    size TEXT NOT NULL,
    price_paise INTEGER NOT NULL CHECK (price_paise > 0),
    available INTEGER NOT NULL CHECK (available >= 0)
);

CREATE TABLE IF NOT EXISTS orders (
    ref TEXT PRIMARY KEY,
    checkout_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    pin TEXT NOT NULL,
    subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise > 0),
    shipping_paise INTEGER NOT NULL CHECK (shipping_paise >= 0),
    created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
    order_ref TEXT NOT NULL REFERENCES orders (ref),
    sku TEXT NOT NULL,
    jersey TEXT NOT NULL,
    size TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
    unit_paise INTEGER NOT NULL CHECK (unit_paise > 0),
    PRIMARY KEY (order_ref, sku)
);

CREATE TABLE IF NOT EXISTS order_alerts (
    order_ref TEXT PRIMARY KEY REFERENCES orders (ref),
    status TEXT NOT NULL CHECK (status IN (
        'pending', 'sending', 'accepted', 'delivered', 'failed', 'review', 'simulated'
    )),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    available_at BIGINT NOT NULL,
    last_attempt_at BIGINT,
    last_error TEXT,
    attempt_ref TEXT UNIQUE,
    message_id TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS order_alert_queue ON order_alerts (status, available_at, order_ref);
CREATE INDEX IF NOT EXISTS orders_recent ON orders (created_at, ref);
