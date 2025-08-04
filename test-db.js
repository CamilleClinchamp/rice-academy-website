require('dotenv').config();
const { Pool } = require('pg');

// Create a test pool with the same configuration as server.js
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: +(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'rice_academy',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function testDatabase() {
  console.log('🔍 Testing database connection...');
  
  try {
    // Test basic connection
    const client = await pool.connect();
    console.log('✅ Database connection successful');
    
    // Test if required tables exist
    const tablesQuery = `
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN ('students', 'packages', 'user_package_dates', 'daily_coach_assignments', 'users')
      ORDER BY table_name;
    `;
    const tablesResult = await client.query(tablesQuery);
    console.log('📋 Found tables:', tablesResult.rows.map(row => row.table_name));
    
    // Test user_package_dates table structure
    const columnsQuery = `
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND table_name = 'user_package_dates'
      ORDER BY ordinal_position;
    `;
    const columnsResult = await client.query(columnsQuery);
    console.log('📋 user_package_dates columns:', columnsResult.rows.map(row => `${row.column_name} (${row.data_type})`));
    
    // Test if there are any users
    const usersQuery = 'SELECT COUNT(*) as count FROM users;';
    const usersResult = await client.query(usersQuery);
    console.log(`👥 Users in database: ${usersResult.rows[0].count}`);
    
    // Test if there are any students
    const studentsQuery = 'SELECT COUNT(*) as count FROM students;';
    const studentsResult = await client.query(studentsQuery);
    console.log(`🎾 Students in database: ${studentsResult.rows[0].count}`);
    
    // Test if there are any packages
    const packagesQuery = 'SELECT COUNT(*) as count FROM packages;';
    const packagesResult = await client.query(packagesQuery);
    console.log(`📦 Packages in database: ${packagesResult.rows[0].count}`);
    
    client.release();
    console.log('✅ Database test completed successfully');
    
  } catch (err) {
    console.error('❌ Database test failed:', err.message);
    console.log('💡 Make sure:');
    console.log('   1. PostgreSQL is running');
    console.log('   2. Database exists');
    console.log('   3. Environment variables are set correctly');
    console.log('   4. User has proper permissions');
  } finally {
    await pool.end();
  }
}

testDatabase(); 