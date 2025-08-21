require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function testDatabase() {
  try {
    console.log('🔍 Testing database connection...');
    console.log('🔍 DATABASE_URL:', process.env.DATABASE_URL ? 'Set' : 'Not set');
    
    // Test connection
    const result = await pool.query('SELECT NOW()');
    console.log('✅ Database connection successful:', result.rows[0]);
    
    // Check if users table exists
    const tableCheck = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name = 'users'
    `);
    console.log('🔍 Users table exists:', tableCheck.rows.length > 0);
    
    if (tableCheck.rows.length > 0) {
      // Count users
      const userCount = await pool.query('SELECT COUNT(*) FROM users');
      console.log('🔍 Total users in database:', userCount.rows[0].count);
      
      // Check for zachh111 specifically
      const userCheck = await pool.query('SELECT username, email FROM users WHERE username = $1 OR email = $1', ['zachh111']);
      console.log('🔍 Users with username/email zachh111:', userCheck.rows);
      
      // Show first few users
      const sampleUsers = await pool.query('SELECT username, email FROM users LIMIT 5');
      console.log('🔍 Sample users:', sampleUsers.rows);
    }
    
  } catch (error) {
    console.error('❌ Database test failed:', error.message);
  } finally {
    await pool.end();
  }
}

testDatabase();
