const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Webhook handler for Stripe events
async function handleStripeWebhook(req, res) {
  const sig = req.headers['stripe-signature'];
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log('Received Stripe webhook event:', event.type);

  try {
    switch (event.type) {
      case 'payment_intent.succeeded':
        await handlePaymentSucceeded(event.data.object);
        break;
      
      case 'payment_intent.payment_failed':
        await handlePaymentFailed(event.data.object);
        break;
      
      case 'payment_intent.canceled':
        await handlePaymentCanceled(event.data.object);
        break;
      
      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Error processing webhook:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
}

// Handle successful payments
async function handlePaymentSucceeded(paymentIntent) {
  console.log('Processing successful payment:', paymentIntent.id);
  
  const {
    id: stripe_payment_intent_id,
    amount,
    currency,
    payment_method_types,
    metadata,
    created
  } = paymentIntent;

  // Extract customer and package info from metadata
  const customer_id = metadata.customer_id ? parseInt(metadata.customer_id) : null;
  const package_id = metadata.package_id ? parseInt(metadata.package_id) : null;

  const query = `
    INSERT INTO payments (
      stripe_payment_intent_id,
      customer_id,
      package_id,
      amount_paid,
      currency,
      payment_status,
      payment_method,
      created_at,
      metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (stripe_payment_intent_id) 
    DO UPDATE SET 
      payment_status = $6,
      updated_at = CURRENT_TIMESTAMP,
      metadata = $9
  `;

  const values = [
    stripe_payment_intent_id,
    customer_id,
    package_id,
    amount / 100, // Convert from cents to dollars
    currency,
    'succeeded',
    payment_method_types[0] || 'card',
    new Date(created * 1000), // Convert Unix timestamp to Date
    JSON.stringify(metadata)
  ];

  await pool.query(query, values);
  console.log('Payment recorded successfully:', stripe_payment_intent_id);
}

// Handle failed payments
async function handlePaymentFailed(paymentIntent) {
  console.log('Processing failed payment:', paymentIntent.id);
  
  const query = `
    INSERT INTO payments (
      stripe_payment_intent_id,
      customer_id,
      package_id,
      amount_paid,
      currency,
      payment_status,
      payment_method,
      created_at,
      metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (stripe_payment_intent_id) 
    DO UPDATE SET 
      payment_status = $6,
      updated_at = CURRENT_TIMESTAMP,
      metadata = $9
  `;

  const values = [
    paymentIntent.id,
    paymentIntent.metadata.customer_id ? parseInt(paymentIntent.metadata.customer_id) : null,
    paymentIntent.metadata.package_id ? parseInt(paymentIntent.metadata.package_id) : null,
    paymentIntent.amount / 100,
    paymentIntent.currency,
    'failed',
    paymentIntent.payment_method_types[0] || 'card',
    new Date(paymentIntent.created * 1000),
    JSON.stringify(paymentIntent.metadata)
  ];

  await pool.query(query, values);
}

// Handle canceled payments
async function handlePaymentCanceled(paymentIntent) {
  console.log('Processing canceled payment:', paymentIntent.id);
  
  const query = `
    UPDATE payments 
    SET payment_status = 'canceled', updated_at = CURRENT_TIMESTAMP
    WHERE stripe_payment_intent_id = $1
  `;

  await pool.query(query, [paymentIntent.id]);
}

module.exports = { handleStripeWebhook };
