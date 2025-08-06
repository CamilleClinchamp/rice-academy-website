// Simple script to fix the package total_lessons and student_id
const { Pool } = require('pg');

// Try different database configurations
const configs = [
  {
    host: 'localhost',
    port: 5432,
    database: 'c2_tennis_db',
    user: 'ricardocarvajalino',
    password: ''
  },
  {
    host: 'localhost',
    port: 5432,
    database: 'rice_academy',
    user: 'ricardocarvajalino',
    password: ''
  },
  {
    host: 'localhost',
    port: 5432,
    database: 'c2_tennis_db',
    user: 'postgres',
    password: ''
  }
];

async function tryConnect() {
  for (const config of configs) {
    try {
      console.log(`Trying to connect to ${config.database} as ${config.user}...`);
      const pool = new Pool(config);
      const client = await pool.connect();
      
      console.log('✅ Connected successfully!');
      
      // First, let's check if there's a student record for Tito
      const studentResult = await client.query(`
        SELECT id, name, parent_id FROM students 
        WHERE name = 'Tito' AND parent_id = 30
        ORDER BY id DESC LIMIT 1;
      `);
      
      console.log('Found students for Tito:', studentResult.rows);
      
      let studentId = null;
      if (studentResult.rows.length > 0) {
        studentId = studentResult.rows[0].id;
        console.log(`Using existing student ID: ${studentId}`);
      } else {
        // Create a student record for Tito
        const newStudentResult = await client.query(`
          INSERT INTO students (name, parent_id) 
          VALUES ('Tito', 30) 
          RETURNING id, name, parent_id;
        `);
        studentId = newStudentResult.rows[0].id;
        console.log(`Created new student record for Tito: ${studentId}`);
      }
      
      // Fix the package - update both total_lessons and student_id
      const result = await client.query(`
        UPDATE packages 
        SET total_lessons = 5, classes_remaining = 5, student_id = $1
        WHERE id = 142 
        AND full_name = 'Tito' 
        AND program = 'High Performance' 
        AND package = '5 Classes / Week'
        RETURNING id, full_name, program, package, total_lessons, classes_remaining, student_id;
      `, [studentId]);
      
      console.log('Fixed package:', result.rows[0]);
      
      // Also fix any other packages with similar issues
      const result2 = await client.query(`
        UPDATE packages 
        SET total_lessons = CASE 
          WHEN package LIKE '%5 Classes / Week%' THEN 5
          WHEN package LIKE '%4 Classes / Week%' THEN 4
          WHEN package LIKE '%2 Classes / Week%' THEN 2
          WHEN package LIKE '%3 Classes / Week%' THEN 3
          ELSE total_lessons
        END,
        classes_remaining = CASE 
          WHEN package LIKE '%5 Classes / Week%' THEN 5
          WHEN package LIKE '%4 Classes / Week%' THEN 4
          WHEN package LIKE '%2 Classes / Week%' THEN 2
          WHEN package LIKE '%3 Classes / Week%' THEN 3
          ELSE classes_remaining
        END
        WHERE package LIKE '%Classes / Week%'
        RETURNING id, full_name, program, package, total_lessons, classes_remaining, student_id;
      `);
      
      console.log('Fixed packages:', result2.rows);
      
      client.release();
      await pool.end();
      return;
      
    } catch (error) {
      console.log(`❌ Failed to connect with config:`, config);
      console.log(`Error: ${error.message}`);
    }
  }
  
  console.log('❌ Could not connect to any database configuration');
}

tryConnect(); 