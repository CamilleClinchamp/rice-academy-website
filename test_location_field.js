const { Pool } = require('pg');

// Database configuration - update these values with your actual database credentials
const pool = new Pool({
  user: process.env.DB_USER || 'your_db_user',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'your_db_name',
  password: process.env.DB_PASSWORD || 'your_db_password',
  port: process.env.DB_PORT || 5432,
});

async function testLocationField() {
  const client = await pool.connect();
  
  try {
    console.log('Testing location field functionality...\n');
    
    // 1. Check if location column exists
    console.log('1. Checking table structure...');
    const structureResult = await client.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns 
      WHERE table_name = 'classes' AND column_name = 'location';
    `);
    
    if (structureResult.rows.length === 0) {
      console.log('❌ Location column does not exist! Adding it now...');
      await client.query('ALTER TABLE classes ADD COLUMN location VARCHAR(255);');
      console.log('✅ Location column added successfully!');
    } else {
      console.log('✅ Location column exists:', structureResult.rows[0]);
    }
    
    // 2. Check current data
    console.log('\n2. Checking current classes data...');
    const dataResult = await client.query(`
      SELECT id, type, date, location 
      FROM classes 
      ORDER BY date DESC 
      LIMIT 5;
    `);
    
    console.log('Current classes:');
    dataResult.rows.forEach(row => {
      console.log(`  ID: ${row.id}, Type: ${row.type}, Date: ${row.date}, Location: ${row.location || 'NULL'}`);
    });
    
    // 3. Test updating a class with location
    if (dataResult.rows.length > 0) {
      const testClass = dataResult.rows[0];
      console.log(`\n3. Testing update of class ID ${testClass.id}...`);
      
      const updateResult = await client.query(`
        UPDATE classes 
        SET location = 'Test Location - ' || NOW()::text
        WHERE id = $1
        RETURNING id, type, location;
      `, [testClass.id]);
      
      if (updateResult.rows.length > 0) {
        console.log('✅ Update successful:', updateResult.rows[0]);
      } else {
        console.log('❌ Update failed');
      }
    }
    
    // 4. Test inserting a new class with location
    console.log('\n4. Testing insert with location...');
    const insertResult = await client.query(`
      INSERT INTO classes (type, date, start_time, end_time, location)
      VALUES ('Test Class', CURRENT_DATE, '10:00', '11:00', 'Test Court 1')
      RETURNING id, type, location;
    `);
    
    if (insertResult.rows.length > 0) {
      console.log('✅ Insert successful:', insertResult.rows[0]);
      
      // Clean up test data
      await client.query('DELETE FROM classes WHERE type = $1', ['Test Class']);
      console.log('✅ Test data cleaned up');
    } else {
      console.log('❌ Insert failed');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the test
testLocationField().catch(console.error); 