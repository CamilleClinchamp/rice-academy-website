require('dotenv').config();
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function syncStripePayments() {
  console.log('🔄 Starting Stripe payments sync...');
  
  try {
    let hasMore = true;
    let startingAfter = null;
    let totalProcessed = 0;
    
    while (hasMore) {
      const options = {
        limit: 100,
        created: {
          gte: Math.floor((Date.now() - 365 * 24 * 60 * 60 * 1000) / 1000) // Last 365 days
        }
      };
      
      if (startingAfter) {
        options.starting_after = startingAfter;
      }
      
      const paymentIntents = await stripe.paymentIntents.list(options);
      
      console.log(`📦 Processing ${paymentIntents.data.length} payment intents...`);
      
      for (const paymentIntent of paymentIntents.data) {
        try {
          await processPaymentIntent(paymentIntent);
          totalProcessed++;
        } catch (error) {
          console.error(`❌ Error processing payment ${paymentIntent.id}:`, error.message);
        }
      }
      
      hasMore = paymentIntents.has_more;
      startingAfter = paymentIntents.data[paymentIntents.data.length - 1]?.id;
      
      console.log(`✅ Processed ${totalProcessed} payments so far...`);
    }
    
    console.log(`🎉 Sync completed! Total payments processed: ${totalProcessed}`);
    
  } catch (error) {
    console.error('❌ Sync failed:', error);
  } finally {
    await pool.end();
  }
}

async function processPaymentIntent(paymentIntent) {
  const {
    id: stripe_payment_intent_id,
    amount,
    currency,
    payment_method_types,
    metadata,
    created,
    status
  } = paymentIntent;
  
  // Extract customer and package info from metadata
  const customer_id = metadata.customer_id ? parseInt(metadata.customer_id) : null;
  const package_id = metadata.package_id ? parseInt(metadata.package_id) : null;
  
  // Map Stripe status to our status
  let payment_status = 'pending';
  if (status === 'succeeded') payment_status = 'succeeded';
  else if (status === 'canceled') payment_status = 'canceled';
  else if (status === 'requires_payment_method') payment_status = 'failed';
  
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
    payment_status,
    payment_method_types[0] || 'card',
    new Date(created * 1000), // Convert Unix timestamp to Date
    JSON.stringify(metadata)
  ];
  
  await pool.query(query, values);
}

// Run the sync if this file is executed directly
if (require.main === module) {
  syncStripePayments().catch(console.error);
}

module.exports = { syncStripePayments };
