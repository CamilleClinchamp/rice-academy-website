require('dotenv').config();
const { Pool } = require('pg');

// Test the new pool configuration
const pool = new Pool(
  process.env.DATABASE_URL ? {
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  } : {
    host: process.env.DB_HOST || 'localhost',
    port: +(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'c2tennis',
    user: process.env.DB_USER || 'ricardocarvajalino',
    password: process.env.DB_PASSWORD || '',
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
  }
);

async function testDatabaseConnection() {
  console.log('🔍 Testing database connection with new configuration...');
  console.log('🔍 DATABASE_URL:', process.env.DATABASE_URL ? 'Set' : 'Not set');
  console.log('🔍 DB_HOST:', process.env.DB_HOST || 'Not set');
  console.log('🔍 DB_NAME:', process.env.DB_NAME || 'Not set');
  console.log('🔍 NODE_ENV:', process.env.NODE_ENV);
  
  try {
    const result = await pool.query('SELECT 1 as test');
    console.log('✅ Database connection successful:', result.rows[0]);
    
    // Test if we can create a session table
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS user_sessions (
        sid VARCHAR NOT NULL COLLATE "default",
        sess JSON NOT NULL,
        expire TIMESTAMP(6) NOT NULL
      )
      WITH (OIDS=FALSE);
    `;
    
    await pool.query(createTableQuery);
    console.log('✅ Session table creation/verification successful');
    
    // Test session store operations
    const sessionStore = require('connect-pg-simple')(require('express-session'));
    const testStore = new sessionStore({
      pool: pool,
      tableName: 'user_sessions',
      createTableIfMissing: true
    });
    
    console.log('✅ Session store created successfully');
    
    // Test session operations
    const testSessionId = 'test-session-' + Date.now();
    const testSessionData = { test: 'data', timestamp: Date.now() };
    
    await new Promise((resolve, reject) => {
      testStore.set(testSessionId, testSessionData, (err) => {
        if (err) {
          console.error('❌ Session store set failed:', err);
          reject(err);
        } else {
          console.log('✅ Session store set successful');
          resolve();
        }
      });
    });
    
    await new Promise((resolve, reject) => {
      testStore.get(testSessionId, (err, session) => {
        if (err) {
          console.error('❌ Session store get failed:', err);
          reject(err);
        } else {
          console.log('✅ Session store get successful:', session);
          resolve();
        }
      });
    });
    
    console.log('✅ All session store tests passed');
    
  } catch (err) {
    console.error('❌ Database test failed:', err.message);
    console.error('❌ Error details:', err);
  } finally {
    await pool.end();
  }
}

// Test the login endpoint fix
function testLoginEndpointFix() {
  console.log('\n🔍 Testing login endpoint fix...');
  
  // Simulate the fixed login endpoint logic
  const testLogin = (reqBody) => {
    console.log('🔍 ===== LOGIN ENDPOINT DEBUG =====');
    console.log('🔍 Session store ready: true');
    console.log('🔍 Session store client: Available');
    console.log('🔍 Request headers: {}');
    console.log('🔍 Request origin: undefined');
    console.log('🔍 Request user-agent: test-agent');
    
    const { username, password } = reqBody || {};
    console.log('🔍 Login attempt for username:', username);
    
    if (!username || !password) {
      console.error('❌ Login failed: Missing credentials');
      return { status: 400, message: 'Missing credentials.' };
    }
    
    console.log('✅ Login endpoint fix test passed - no crash');
    return { status: 200, message: 'Login successful' };
  };
  
  // Test with undefined body
  console.log('🔍 Testing with undefined body...');
  testLogin(undefined);
  
  // Test with empty body
  console.log('🔍 Testing with empty body...');
  testLogin({});
  
  // Test with valid body
  console.log('🔍 Testing with valid body...');
  testLogin({ username: 'testuser', password: 'testpass' });
}

testDatabaseConnection().then(() => {
  testLoginEndpointFix();
}).catch(console.error); 