require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function testUser() {
  try {
    console.log('🔍 Testing user lookup...');
    
    // Test connection first
    await pool.query('SELECT 1');
    console.log('✅ Database connection successful');
    
    // Check for user with exact username
    const result = await pool.query('SELECT username, email FROM users WHERE username = $1', ['zachh111']);
    console.log('🔍 Users with username "zachh111":', result.rows);
    
    // Check for user with email
    const emailResult = await pool.query('SELECT username, email FROM users WHERE email = $1', ['zachh111']);
    console.log('🔍 Users with email "zachh111":', emailResult.rows);
    
    // Check for any user with similar username
    const similarResult = await pool.query('SELECT username, email FROM users WHERE username ILIKE $1', ['%zachh%']);
    console.log('🔍 Users with similar username:', similarResult.rows);
    
    // Show all usernames
    const allUsers = await pool.query('SELECT username, email FROM users LIMIT 10');
    console.log('🔍 First 10 users:', allUsers.rows);
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
  } finally {
    await pool.end();
  }
}

testUser();
