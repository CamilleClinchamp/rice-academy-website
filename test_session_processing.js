const { Pool } = require('pg');

// Database configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db_t0l9',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Mock session data from your Stripe session
const mockSession = {
  "id": "cs_live_b1htXnEdDodQs5UjX7pokEcbtk7yM2xr7VfbcnfETM8erYxVdUeTt6huI7",
  "object": "checkout.session",
  "amount_subtotal": 16755,
  "amount_total": 16755,
  "created": 1755628157,
  "currency": "usd",
  "customer": "cus_Smk9anh5Ux4iBJ",
  "customer_details": {
    "email": "omar@gmail.com",
    "name": null,
    "phone": null
  },
  "customer_email": null,
  "metadata": {
    "email": "omar@gmail.com",
    "source": "cart_checkout",
    "phone": "6827022027",
    "cart_items": "[{\"id\":1755548744799.2217,\"program\":\"Kids Camp - Weekly (3/wk)\",\"packageName\":\"Kids Weekly Plan\",\"planPrice\":90,\"totalLessons\":3,\"studentName\":\"zach\",\"timestamp\":\"2025-08-18T20:25:44.799Z\"},{\"id\":1755628155811.7278,\"program\":\"Private\",\"packageName\":\"Private\",\"planPrice\":160,\"totalLessons\":1,\"studentName\":\"Mateo Omar\",\"quantity\":2,\"timestamp\":\"2025-08-19T18:29:15.811Z\"}]"
  },
  "mode": "payment",
  "payment_status": "paid", // Changed to paid for testing
  "status": "complete", // Changed to complete for testing
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  }
};

async function testSessionProcessing() {
  const client = await pool.connect();
  
  try {
    console.log('🧪 Testing session processing...');
    console.log('📋 Session ID:', mockSession.id);
    console.log('📋 Customer Email:', mockSession.customer_details.email);
    console.log('📋 Cart Items:', mockSession.metadata.cart_items);
    
    // Parse cart items
    const cartItems = JSON.parse(mockSession.metadata.cart_items);
    console.log('📦 Parsed cart items:', cartItems);
    
    // Transform cart items
    const transformedItems = cartItems.map(item => ({
      program: item.program || item.p,
      packageName: item.packageName || item.n,
      planPrice: item.planPrice || item.pr,
      totalLessons: item.totalLessons || item.t,
      studentName: item.studentName || item.s,
      quantity: item.quantity || 1,
      id: item.id
    }));
    
    console.log('🔄 Transformed items:', transformedItems);
    
    // Check if user exists
    const userResult = await client.query(
      'SELECT id, full_name FROM users WHERE email = $1',
      [mockSession.customer_details.email]
    );
    
    let userId;
    if (userResult.rows.length > 0) {
      userId = userResult.rows[0].id;
      console.log(`👤 Found existing user: ID ${userId}, Name: ${userResult.rows[0].full_name}`);
    } else {
      console.log('👤 User not found, would create new user');
    }
    
    // Check if packages already exist for this session
    const existingPackages = await client.query(
      'SELECT id, full_name, program, package FROM packages WHERE stripe_payment_id = $1 AND deleted_at IS NULL',
      [mockSession.id]
    );
    
    console.log(`📦 Found ${existingPackages.rows.length} existing packages for this session:`);
    existingPackages.rows.forEach(pkg => {
      console.log(`  - ID: ${pkg.id}, Name: ${pkg.full_name}, Program: ${pkg.program}, Package: ${pkg.package}`);
    });
    
    // Check if payment record exists
    const existingPayment = await client.query(
      'SELECT id, amount, status FROM payments WHERE stripe_session_id = $1',
      [mockSession.id]
    );
    
    console.log(`💳 Found ${existingPayment.rows.length} existing payment records for this session:`);
    existingPayment.rows.forEach(payment => {
      console.log(`  - ID: ${payment.id}, Amount: ${payment.amount}, Status: ${payment.status}`);
    });
    
    console.log('\n📊 Summary:');
    console.log(`- Session ID: ${mockSession.id}`);
    console.log(`- Customer: ${mockSession.customer_details.email}`);
    console.log(`- Cart Items: ${transformedItems.length}`);
    console.log(`- Existing Packages: ${existingPackages.rows.length}`);
    console.log(`- Existing Payments: ${existingPayment.rows.length}`);
    
    if (existingPackages.rows.length === 0) {
      console.log('\n❌ No packages found! This indicates the webhook processing failed.');
      console.log('🔍 Possible reasons:');
      console.log('1. Webhook was never received');
      console.log('2. Webhook processing failed with an error');
      console.log('3. Session status was not "complete" when webhook was sent');
      console.log('4. Payment status was not "paid" when webhook was sent');
    } else {
      console.log('\n✅ Packages found! Webhook processing was successful.');
    }
    
  } catch (error) {
    console.error('❌ Error during testing:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

testSessionProcessing();
