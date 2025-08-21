require('dotenv').config();
const { Pool } = require('pg');

console.log('🔍 Testing database connection...');
console.log('🔍 DATABASE_URL:', process.env.DATABASE_URL ? 'Set' : 'Not set');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
  query_timeout: 10000
});

async function testConnection() {
  try {
    console.log('🔄 Attempting to connect...');
    const result = await pool.query('SELECT NOW() as current_time, version() as db_version');
    console.log('✅ Database connection successful!');
    console.log('🕐 Current time:', result.rows[0].current_time);
    console.log('📊 Database version:', result.rows[0].db_version.split(' ')[0]);
    
    // Test user query
    const userResult = await pool.query('SELECT COUNT(*) as user_count FROM users');
    console.log('👥 Total users in database:', userResult.rows[0].user_count);
    
    // Test specific user
    const zachUser = await pool.query('SELECT username, email FROM users WHERE username = $1', ['zachh111']);
    console.log('🔍 Zach user found:', zachUser.rows.length > 0 ? 'Yes' : 'No');
    if (zachUser.rows.length > 0) {
      console.log('📝 User details:', zachUser.rows[0]);
    }
    
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    console.error('💡 Error code:', error.code);
    console.error('💡 Error details:', error);
  } finally {
    await pool.end();
  }
}

testConnection();
