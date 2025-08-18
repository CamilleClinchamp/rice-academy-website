// Test script to verify multiple cart items processing
const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db'
});

async function testCartMultipleItems() {
  console.log('🧪 Testing multiple cart items processing...');
  
  // Mock session data based on the actual Stripe webhook
  const mockSession = {
    id: 'cs_live_b1ilTm95gsv8z3Hhm7maJEP9EoST26blZU5atAqHx0Nr37lRq2DJpxdbIx',
    customer_details: {
      email: 'zacharycapone@gmail.com',
      name: 'zach'
    },
    amount_total: 0, // 100% off coupon
    currency: 'usd',
    payment_status: 'paid',
    metadata: {
      cart_items: '[{"p":"Adult Clinic - Day Pass","n":"Adult Clinic","pr":25,"t":1,"s":"zach"},{"p":"Kids Camp - Weekly (3/wk)","n":"Kids Weekly Plan","pr":90,"t":3,"s":"zach"},{"p":"Private Lesson","n":"Private","pr":80,"t":1,"s":"zach"},{"p":"High Performance - 4 Classes / Week","n":"4 Classes / Week","pr":136,"t":4,"s":"zach"}]',
      email: 'zacharycapone@gmail.com',
      phone: '2142186753',
      source: 'cart_checkout'
    }
  };

  const client = await pool.connect();
  
  try {
    // Start transaction
    await client.query('BEGIN');
    
    console.log('📦 Parsing cart items...');
    const cartItemsString = mockSession.metadata.cart_items;
    const cartItems = JSON.parse(cartItemsString);
    
    console.log(`📦 Found ${cartItems.length} cart items:`);
    cartItems.forEach((item, index) => {
      console.log(`  ${index + 1}. ${item.p} - ${item.n} - $${item.pr} - ${item.t} lessons - Student: ${item.s}`);
    });
    
    // Transform cart items
    const transformedItems = cartItems.map(item => ({
      program: item.p,
      packageName: item.n,
      planPrice: item.pr,
      totalLessons: item.t,
      studentName: item.s
    }));
    
    console.log('🔄 Processing each cart item...');
    
    for (let i = 0; i < transformedItems.length; i++) {
      const item = transformedItems[i];
      console.log(`\n📦 Processing item ${i + 1}/${transformedItems.length}: ${item.program}`);
      
      // Check if package already exists (idempotency check)
      const existingCheck = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND program = $2 AND full_name = $3',
        [mockSession.id, item.program, item.studentName]
      );
      
      if (existingCheck.rows.length > 0) {
        console.log(`⚠️ Package already exists for ${item.program} - ${item.studentName}`);
        continue;
      }
      
      // Find or create user
      let userId = null;
      const userResult = await client.query(
        'SELECT id FROM users WHERE email = $1',
        [mockSession.customer_details.email]
      );
      
      if (userResult.rows.length > 0) {
        userId = userResult.rows[0].id;
        console.log(`👤 Found existing user ID: ${userId}`);
      } else {
        const newUserResult = await client.query(
          'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
          [mockSession.customer_details.email, item.studentName, mockSession.metadata.phone]
        );
        userId = newUserResult.rows[0].id;
        console.log(`👤 Created new user ID: ${userId}`);
      }
      
      // Calculate package ending date
      const now = new Date();
      now.setMonth(now.getMonth() + 1);
      const packageEndingDate = now.toISOString().slice(0, 10);
      
      // Insert package
      const packageResult = await client.query(
        `INSERT INTO packages (
          user_id, full_name, program, package, email, phone, 
          date_of_purchase, total_lessons, classes_remaining, 
          package_ending_date, stripe_payment_id, account_owner_name
        ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11) RETURNING id`,
        [
          userId,
          item.studentName,
          item.program,
          item.packageName,
          mockSession.customer_details.email,
          mockSession.metadata.phone,
          item.totalLessons,
          item.totalLessons, // classes_remaining starts equal to total_lessons
          packageEndingDate,
          mockSession.id,
          mockSession.customer_details.name
        ]
      );
      
      console.log(`✅ Created package ID: ${packageResult.rows[0].id}`);
    }
    
    // Check final results
    console.log('\n📊 Final database state:');
    const finalPackages = await client.query(
      'SELECT id, program, package, full_name, total_lessons FROM packages WHERE stripe_payment_id = $1 ORDER BY id',
      [mockSession.id]
    );
    
    console.log(`📦 Total packages created: ${finalPackages.rows.length}`);
    finalPackages.rows.forEach((pkg, index) => {
      console.log(`  ${index + 1}. ID: ${pkg.id} - ${pkg.program} - ${pkg.package} - ${pkg.full_name} - ${pkg.total_lessons} lessons`);
    });
    
    // Rollback to avoid affecting the database
    await client.query('ROLLBACK');
    console.log('\n🔄 Transaction rolled back (test only)');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    await client.query('ROLLBACK');
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the test
testCartMultipleItems().catch(console.error);
