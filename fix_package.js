require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: +(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'rice_academy',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function fixPackage() {
  const client = await pool.connect();
  try {
    console.log('Fixing package total_lessons...');
    
    // Fix the specific package for Tito
    const result = await client.query(`
      UPDATE packages 
      SET total_lessons = 5, classes_remaining = 5
      WHERE id = 142 
      AND full_name = 'Tito' 
      AND program = 'High Performance' 
      AND package = '5 Classes / Week'
      RETURNING id, full_name, program, package, total_lessons, classes_remaining;
    `);
    
    console.log('Fixed package:', result.rows[0]);
    
    // Also fix any other packages that might have the same issue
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
      RETURNING id, full_name, program, package, total_lessons, classes_remaining;
    `);
    
    console.log('Fixed packages:', result2.rows);
    
  } catch (error) {
    console.error('Error fixing package:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

fixPackage(); 