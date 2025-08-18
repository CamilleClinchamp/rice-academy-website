// Script to manually process the failed cart webhook and create missing packages
const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db'
});

async function fixMissingCartPackages() {
  console.log('🔧 Fixing missing cart packages for session: cs_live_b1ilTm95gsv8z3Hhm7maJEP9EoST26blZU5atAqHx0Nr37lRq2DJpxdbIx');
  
  // Session data from the actual Stripe webhook
  const sessionId = 'cs_live_b1ilTm95gsv8z3Hhm7maJEP9EoST26blZU5atAqHx0Nr37lRq2DJpxdbIx';
  const customerEmail = 'zacharycapone@gmail.com';
  const cartItemsString = '[{"p":"Adult Clinic - Day Pass","n":"Adult Clinic","pr":25,"t":1,"s":"zach"},{"p":"Kids Camp - Weekly (3/wk)","n":"Kids Weekly Plan","pr":90,"t":3,"s":"zach"},{"p":"Private Lesson","n":"Private","pr":80,"t":1,"s":"zach"},{"p":"High Performance - 4 Classes / Week","n":"4 Classes / Week","pr":136,"t":4,"s":"zach"}]';
  
  const client = await pool.connect();
  
  try {
    // Start transaction
    await client.query('BEGIN');
    
    // Check existing packages for this session
    console.log('🔍 Checking existing packages...');
    const existingPackages = await client.query(
      'SELECT id, program, package, full_name FROM packages WHERE stripe_payment_id = $1',
      [sessionId]
    );
    
    console.log(`📦 Found ${existingPackages.rows.length} existing packages:`);
    existingPackages.rows.forEach((pkg, index) => {
      console.log(`  ${index + 1}. ${pkg.program} - ${pkg.package} - ${pkg.full_name}`);
    });
    
    // Parse cart items
    const cartItems = JSON.parse(cartItemsString);
    console.log(`📦 Processing ${cartItems.length} cart items...`);
    
    // Transform cart items
    const transformedItems = cartItems.map(item => ({
      program: item.p,
      packageName: item.n,
      planPrice: item.pr,
      totalLessons: item.t,
      studentName: item.s
    }));
    
    // Find user
    const userResult = await client.query(
      'SELECT id, full_name FROM users WHERE email = $1',
      [customerEmail]
    );
    
    if (userResult.rows.length === 0) {
      throw new Error(`User not found with email: ${customerEmail}`);
    }
    
    const userId = userResult.rows[0].id;
    const accountOwnerName = userResult.rows[0].full_name;
    console.log(`👤 Found user: ID ${userId}, Name: ${accountOwnerName}`);
    
    // Process each cart item
    let createdCount = 0;
    
    for (let i = 0; i < transformedItems.length; i++) {
      const item = transformedItems[i];
      console.log(`\n📦 Processing item ${i + 1}/${transformedItems.length}: ${item.program}`);
      
      // Check if this specific package already exists
      const existingCheck = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND program = $2 AND full_name = $3',
        [sessionId, item.program, item.studentName]
      );
      
      if (existingCheck.rows.length > 0) {
        console.log(`⚠️ Package already exists for ${item.program} - ${item.studentName}`);
        continue;
      }
      
      // Find or create student
      let studentId = null;
      const studentResult = await client.query(
        'SELECT id FROM students WHERE name = $1 AND parent_id = $2',
        [item.studentName, userId]
      );
      
      if (studentResult.rows.length > 0) {
        studentId = studentResult.rows[0].id;
        console.log(`👤 Found existing student ID: ${studentId}`);
      } else {
        const newStudentResult = await client.query(
          'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id',
          [item.studentName, userId]
        );
        studentId = newStudentResult.rows[0].id;
        console.log(`👤 Created new student ID: ${studentId}`);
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
          package_ending_date, stripe_payment_id, student_id, account_owner_name
        ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [
          userId,
          item.studentName,
          item.program,
          item.packageName,
          customerEmail,
          '2142186753', // phone from metadata
          item.totalLessons,
          item.totalLessons, // classes_remaining starts equal to total_lessons
          packageEndingDate,
          sessionId,
          studentId,
          accountOwnerName
        ]
      );
      
      console.log(`✅ Created package ID: ${packageResult.rows[0].id}`);
      createdCount++;
    }
    
    // Check final results
    console.log('\n📊 Final database state:');
    const finalPackages = await client.query(
      'SELECT id, program, package, full_name, total_lessons FROM packages WHERE stripe_payment_id = $1 ORDER BY id',
      [sessionId]
    );
    
    console.log(`📦 Total packages for session: ${finalPackages.rows.length}`);
    finalPackages.rows.forEach((pkg, index) => {
      console.log(`  ${index + 1}. ID: ${pkg.id} - ${pkg.program} - ${pkg.package} - ${pkg.full_name} - ${pkg.total_lessons} lessons`);
    });
    
    // Commit the transaction
    await client.query('COMMIT');
    console.log(`\n✅ Successfully created ${createdCount} missing packages`);
    
  } catch (error) {
    console.error('❌ Error fixing missing packages:', error);
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the fix
fixMissingCartPackages().catch(console.error);
