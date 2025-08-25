-- Create payments table to track actual amounts paid by customers
CREATE TABLE IF NOT EXISTS payments (
    id SERIAL PRIMARY KEY,
    stripe_payment_intent_id VARCHAR(255) UNIQUE,
    customer_id INTEGER REFERENCES customers(id),
    package_id INTEGER REFERENCES packages(id),
    amount_paid DECIMAL(10,2) NOT NULL,
    currency VARCHAR(3) DEFAULT 'usd',
    payment_status VARCHAR(50) NOT NULL, -- 'succeeded', 'pending', 'failed', 'canceled'
    payment_method VARCHAR(50), -- 'card', 'bank_transfer', etc.
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    metadata JSONB -- Store additional Stripe metadata
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_payments_stripe_id ON payments(stripe_payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer_id ON payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_package_id ON payments(package_id);
CREATE INDEX IF NOT EXISTS idx_payments_created_at ON payments(created_at);

-- Add comments for documentation
COMMENT ON TABLE payments IS 'Tracks all actual payments made by customers through Stripe';
COMMENT ON COLUMN payments.stripe_payment_intent_id IS 'Stripe PaymentIntent ID for tracking';
COMMENT ON COLUMN payments.amount_paid IS 'Actual amount paid in cents (Stripe format)';
COMMENT ON COLUMN payments.payment_status IS 'Current status of the payment';
COMMENT ON COLUMN payments.metadata IS 'Additional Stripe metadata stored as JSON';
