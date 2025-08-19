const { Pool } = require('pg');

// Database configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db_t0l9',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Session data from your Stripe session
const sessionData = {
  "id": "cs_live_b1htXnEdDodQs5UjX7pokEcbtk7yM2xr7VfbcnfETM8erYxVdUeTt6huI7",
  "amount_total": 16755,
  "currency": "usd",
  "customer": "cus_Smk9anh5Ux4iBJ",
  "customer_details": {
    "email": "omar@gmail.com",
    "name": null,
    "phone": null
  },
  "metadata": {
    "email": "omar@gmail.com",
    "source": "cart_checkout",
    "phone": "6827022027",
    "cart_items": "[{\"id\":1755548744799.2217,\"program\":\"Kids Camp - Weekly (3/wk)\",\"packageName\":\"Kids Weekly Plan\",\"planPrice\":90,\"totalLessons\":3,\"studentName\":\"zach\",\"timestamp\":\"2025-08-18T20:25:44.799Z\"},{\"id\":1755628155811.7278,\"program\":\"Private\",\"packageName\":\"Private\",\"planPrice\":160,\"totalLessons\":1,\"studentName\":\"Mateo Omar\",\"quantity\":2,\"timestamp\":\"2025-08-19T18:29:15.811Z\"}]"
  },
  "payment_status": "paid",
  "status": "complete"
};

async function manualProcessSession() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Manually processing session...');
    console.log('📋 Session ID:', sessionData.id);
    
    // Start transaction
    await client.query('BEGIN');
    
    // Parse cart items
    const cartItems = JSON.parse(sessionData.metadata.cart_items);
    console.log(`📦 Processing ${cartItems.length} cart items`);
    
    // Find or create user
    let userId;
    const userResult = await client.query(
      'SELECT id, full_name FROM users WHERE email = $1',
      [sessionData.customer_details.email]
    );
    
    if (userResult.rows.length > 0) {
      userId = userResult.rows[0].id;
      console.log(`👤 Found existing user: ID ${userId}, Name: ${userResult.rows[0].full_name}`);
    } else {
      // Create new user
      const newUserResult = await client.query(
        'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id, full_name',
        [sessionData.customer_details.email, 'Omar', sessionData.metadata.phone]
      );
      userId = newUserResult.rows[0].id;
      console.log(`👤 Created new user: ID ${userId}, Name: ${newUserResult.rows[0].full_name}`);
    }
    
    // Create payment record
    const paymentResult = await client.query(
      `INSERT INTO payments (
        user_id, 
        stripe_session_id, 
        amount, 
        currency, 
        status, 
        metadata
      ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        userId,
        sessionData.id,
        sessionData.amount_total,
        sessionData.currency,
        'completed',
        JSON.stringify(sessionData.metadata)
      ]
    );
    console.log(`💳 Created payment record: ID ${paymentResult.rows[0].id}`);
    
    // Process each cart item
    for (let i = 0; i < cartItems.length; i++) {
      const item = cartItems[i];
      console.log(`\n📦 Processing item ${i + 1}/${cartItems.length}:`);
      console.log(`  - Program: ${item.program}`);
      console.log(`  - Package: ${item.packageName}`);
      console.log(`  - Student: ${item.studentName}`);
      console.log(`  - Price: $${item.planPrice}`);
      console.log(`  - Lessons: ${item.totalLessons}`);
      
      // Find or create student
      let studentId = null;
      if (item.studentName && item.studentName !== sessionData.customer_details.email) {
        const studentResult = await client.query(
          'SELECT id, name FROM students WHERE name = $1 AND parent_id = $2',
          [item.studentName, userId]
        );
        
        if (studentResult.rows.length > 0) {
          studentId = studentResult.rows[0].id;
          console.log(`👤 Found existing student: ID ${studentId}, Name: ${studentResult.rows[0].name}`);
        } else {
          // Create new student
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
            [item.studentName, userId]
          );
          studentId = newStudentResult.rows[0].id;
          console.log(`👤 Created new student: ID ${studentId}, Name: ${newStudentResult.rows[0].name}`);
        }
      }
      
      // Set package ending date to 1 month from now
      const packageEndingDate = new Date();
      packageEndingDate.setMonth(packageEndingDate.getMonth() + 1);
      
      // Create the package
      const packageResult = await client.query(
        `INSERT INTO packages (
          user_id, full_name, program, package, email, phone, date_of_purchase, 
          total_lessons, classes_remaining, package_ending_date, stripe_payment_id, 
          student_id, account_owner_name
        ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12)
        RETURNING id`,
        [
          userId,
          item.studentName,
          item.program,
          item.packageName,
          sessionData.customer_details.email,
          sessionData.metadata.phone,
          item.totalLessons,
          item.totalLessons, // classes_remaining starts equal to total_lessons
          packageEndingDate.toISOString().slice(0, 10),
          sessionData.id,
          studentId,
          sessionData.customer_details.email
        ]
      );
      
      const packageId = packageResult.rows[0].id;
      console.log(`✅ Created package ID ${packageId} for ${item.studentName}`);
    }
    
    // Commit transaction
    await client.query('COMMIT');
    console.log('\n🎉 Successfully processed session and created all packages!');
    
    // Verify packages were created
    const createdPackages = await client.query(
      'SELECT id, full_name, program, package FROM packages WHERE stripe_payment_id = $1 AND deleted_at IS NULL',
      [sessionData.id]
    );
    
    console.log(`\n📦 Created ${createdPackages.rows.length} packages:`);
    createdPackages.rows.forEach(pkg => {
      console.log(`  - ID: ${pkg.id}, Name: ${pkg.full_name}, Program: ${pkg.program}, Package: ${pkg.package}`);
    });
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Error processing session:', error);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

manualProcessSession();
