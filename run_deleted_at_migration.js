const { Pool } = require('pg');

// Database configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db_t0l9',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function runMigration() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Running migration to add deleted_at column to packages table...');
    
    // Add deleted_at column
    await client.query(`
      ALTER TABLE packages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;
    `);
    console.log('✅ Added deleted_at column to packages table');
    
    // Add index for better performance
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_packages_deleted_at ON packages(deleted_at);
    `);
    console.log('✅ Added index on deleted_at column');
    
    // Add comment
    await client.query(`
      COMMENT ON COLUMN packages.deleted_at IS 'Timestamp when package was marked as deleted. NULL means active package.';
    `);
    console.log('✅ Added column comment');
    
    console.log('🎉 Migration completed successfully!');
    console.log('');
    console.log('📋 Next steps:');
    console.log('1. Restart your server to use the updated webhook handlers');
    console.log('2. When you delete packages now, they will be marked as deleted instead of hard deleted');
    console.log('3. Webhooks will not recreate deleted packages');
    console.log('4. To view deleted packages, use: SELECT * FROM packages WHERE deleted_at IS NOT NULL');
    console.log('5. To permanently delete packages, use: DELETE FROM packages WHERE deleted_at IS NOT NULL');
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();
