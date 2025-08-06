const { Pool } = require('pg');

// Connect to the correct database
const pool = new Pool({
  host: 'localhost',
  port: 5432,
  database: 'postgres', // This is the actual database name
  user: 'ricardocarvajalino', // This is the actual user
  password: ''
});

async function fixPackages() {
  const client = await pool.connect();
  try {
    console.log('🔧 Fixing package total_lessons and student_ids...');
    
    // First, let's check what packages need fixing
    const packagesQuery = `
      SELECT id, full_name, program, package, total_lessons, classes_remaining, student_id, user_id
      FROM packages 
      WHERE package LIKE '%Classes / Week%'
      ORDER BY id DESC;
    `;
    const packagesResult = await client.query(packagesQuery);
    console.log('📦 Packages that need fixing:', packagesResult.rows);
    
    let fixedCount = 0;
    
    for (const pkg of packagesResult.rows) {
      console.log(`🔧 Processing package ${pkg.id}: ${pkg.full_name} - ${pkg.package}`);
      
      // Determine correct total_lessons based on package name
      let correctTotalLessons = 1; // default
      if (pkg.package.includes('5 Classes / Week')) correctTotalLessons = 5;
      else if (pkg.package.includes('4 Classes / Week')) correctTotalLessons = 4;
      else if (pkg.package.includes('2 Classes / Week')) correctTotalLessons = 2;
      else if (pkg.package.includes('3 Classes / Week')) correctTotalLessons = 3;
      
      // Check if student_id needs to be fixed
      let studentId = pkg.student_id;
      if (!studentId && pkg.user_id) {
        // Try to find or create student record
        const studentResult = await client.query(
          'SELECT id FROM students WHERE name = $1 AND parent_id = $2',
          [pkg.full_name, pkg.user_id]
        );
        
        if (studentResult.rows.length > 0) {
          studentId = studentResult.rows[0].id;
          console.log(`👤 Found existing student for ${pkg.full_name}: ${studentId}`);
        } else {
          // Create new student record
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id',
            [pkg.full_name, pkg.user_id]
          );
          studentId = newStudentResult.rows[0].id;
          console.log(`👤 Created new student for ${pkg.full_name}: ${studentId}`);
        }
      }
      
      // Update the package
      const updateResult = await client.query(`
        UPDATE packages 
        SET total_lessons = $1, classes_remaining = $1, student_id = $2
        WHERE id = $3
        RETURNING id, full_name, program, package, total_lessons, classes_remaining, student_id;
      `, [correctTotalLessons, studentId, pkg.id]);
      
      if (updateResult.rows.length > 0) {
        console.log(`✅ Fixed package ${pkg.id}:`, updateResult.rows[0]);
        fixedCount++;
      }
    }
    
    console.log(`🎉 Successfully fixed ${fixedCount} packages!`);
    
  } catch (error) {
    console.error('❌ Error fixing packages:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

fixPackages(); 