const { Pool } = require('pg');

// Database configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function fixMissingPackages() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Fixing missing packages for cart purchase...');
    
    // The session ID from the Stripe webhook
    const sessionId = 'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v';
    
    // Check what packages already exist for this session
    const existingPackages = await client.query(
      'SELECT * FROM packages WHERE stripe_payment_id = $1',
      [sessionId]
    );
    
    console.log(`📦 Found ${existingPackages.rows.length} existing packages for session ${sessionId}:`);
    existingPackages.rows.forEach(pkg => {
      console.log(`  - ID: ${pkg.id}, Program: ${pkg.program}, Student: ${pkg.full_name}`);
    });
    
    // The cart items that should have been created
    const expectedCartItems = [
      {
        program: "High Performance - 4 Classes / Week",
        packageName: "4 Classes / Week",
        planPrice: 136,
        totalLessons: 4,
        studentName: "Zachary Capone"
      },
      {
        program: "Private Lesson",
        packageName: "Private",
        planPrice: 80,
        totalLessons: 1,
        studentName: "zach"
      },
      {
        program: "Kids Camp - Weekly (3/wk)",
        packageName: "Kids Weekly Plan",
        planPrice: 90,
        totalLessons: 3,
        studentName: "Zachary Capone"
      },
      {
        program: "Adult Clinic - Day Pass",
        packageName: "Adult Clinic",
        planPrice: 25,
        totalLessons: 1,
        studentName: "Zachary Capone"
      }
    ];
    
    console.log(`📦 Expected ${expectedCartItems.length} packages from cart`);
    
    // Find the user ID for Zachary Capone
    const userResult = await client.query(
      'SELECT id FROM users WHERE email = $1',
      ['zacharycapone@gmail.com']
    );
    
    if (userResult.rows.length === 0) {
      console.error('❌ User not found: zacharycapone@gmail.com');
      return;
    }
    
    const userId = userResult.rows[0].id;
    console.log(`👤 Found user ID: ${userId}`);
    
    // Create missing packages
    let createdCount = 0;
    
    for (const item of expectedCartItems) {
      // Check if this package already exists
      const existingPackage = existingPackages.rows.find(pkg => 
        pkg.program === item.program && pkg.full_name === item.studentName
      );
      
      if (existingPackage) {
        console.log(`✅ Package already exists: ${item.program} for ${item.studentName}`);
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
      } else {
        const newStudentResult = await client.query(
          'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id',
          [item.studentName, userId]
        );
        studentId = newStudentResult.rows[0].id;
        console.log(`👤 Created student: ${item.studentName} (ID: ${studentId})`);
      }
      
      // Set package ending date to 1 month from now
      const packageEndingDate = new Date();
      packageEndingDate.setMonth(packageEndingDate.getMonth() + 1);
      
      // Insert the package
      const packageResult = await client.query(
        `INSERT INTO packages (
          user_id, full_name, program, package, email, phone, 
          date_of_purchase, total_lessons, classes_remaining, 
          package_ending_date, stripe_payment_id, student_id, account_owner_name
        ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12)
        RETURNING id`,
        [
          userId,                    // user_id
          item.studentName,          // full_name
          item.program,              // program
          item.packageName,          // package
          'zacharycapone@gmail.com', // email
          '2142186753',              // phone
          item.totalLessons,         // total_lessons
          item.totalLessons,         // classes_remaining
          packageEndingDate.toISOString().slice(0, 10), // package_ending_date
          sessionId,                 // stripe_payment_id
          studentId,                 // student_id
          'Zachary Capone'           // account_owner_name
        ]
      );
      
      console.log(`✅ Created package: ${item.program} for ${item.studentName} (ID: ${packageResult.rows[0].id})`);
      createdCount++;
    }
    
    console.log(`🎉 Successfully created ${createdCount} missing packages`);
    
  } catch (error) {
    console.error('❌ Error fixing missing packages:', error);
  } finally {
    client.release();
  }
}

// Run the fix
fixMissingPackages().then(() => {
  console.log('🔧 Fix completed');
  process.exit(0);
}).catch(error => {
  console.error('❌ Fix failed:', error);
  process.exit(1);
});
