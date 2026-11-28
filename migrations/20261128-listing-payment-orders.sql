-- Apply explicitly after approval, before enabling paid listing checkout.
CREATE TABLE IF NOT EXISTS listing_payment_orders (
    order_id TEXT PRIMARY KEY,
    listing_id UUID NOT NULL REFERENCES market_listings(id) ON DELETE CASCADE,
    amount_uah INTEGER NOT NULL CHECK (amount_uah > 0),
    paid_at TIMESTAMPTZ
);
