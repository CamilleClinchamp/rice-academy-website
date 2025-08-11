const { Pool } = require('pg');

// Database configuration - update these values with your actual database credentials
const pool = new Pool({
  user: process.env.DB_USER || 'your_db_user',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'your_db_name',
  password: process.env.DB_PASSWORD || 'your_db_password',
  port: process.env.DB_PORT || 5432,
});

async function runMigration() {
  const client = await pool.connect();
  
  try {
    console.log('Starting migration: Adding location column to classes table...');
    
    // Add location column
    await client.query(`
      ALTER TABLE classes ADD COLUMN IF NOT EXISTS location VARCHAR(255);
    `);
    
    // Add comment
    await client.query(`
      COMMENT ON COLUMN classes.location IS 'Location where the class will be held (e.g., Court 1, Main Courts, etc.)';
    `);
    
    console.log('Migration completed successfully!');
    console.log('Location column has been added to the classes table.');
    
    // Show the updated table structure
    const result = await client.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns 
      WHERE table_name = 'classes' 
      ORDER BY ordinal_position;
    `);
    
    console.log('\nUpdated table structure:');
    console.table(result.rows);
    
  } catch (error) {
    console.error('Migration failed:', error);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the migration
runMigration().catch(console.error); 