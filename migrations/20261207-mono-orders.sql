CREATE TABLE IF NOT EXISTS mono_payment_orders (
    id UUID PRIMARY KEY,
    buyer_id UUID NOT NULL,
    target_id UUID NOT NULL,
    plan_id UUID,
    service TEXT NOT NULL CHECK (service IN ('listing','history','business')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency INTEGER NOT NULL DEFAULT 980 CHECK (currency = 980),
    invoice_id TEXT UNIQUE,
    page_url TEXT,
    state TEXT NOT NULL DEFAULT 'created' CHECK (state IN ('created','success','failure','expired','reversed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    activated_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS mono_open_order
    ON mono_payment_orders (buyer_id, target_id, service) WHERE state = 'created';
