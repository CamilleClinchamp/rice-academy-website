const { Pool } = require('pg');

// Database configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/c2_tennis_db_t0l9',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function markSessionsAsDeleted() {
  const client = await pool.connect();
  
  try {
    // First, ensure the deleted_stripe_sessions table exists
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS deleted_stripe_sessions (
        id SERIAL PRIMARY KEY,
        stripe_session_id VARCHAR(255) UNIQUE NOT NULL,
        deleted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        deleted_by_user_id INTEGER REFERENCES users(id),
        reason TEXT
      );
    `;
    await client.query(createTableQuery);
    console.log('✅ Deleted sessions table is ready');

    // The specific Stripe session IDs from your query
    const stripeSessionIds = [
      'cs_live_b1zsjTIj765pW3lZaTFOQ9HXDr9Q8HJMRby4L2eg4jCZWnFB8xGSt0Pb6l',
      'cs_live_b1XrSzKuRiWdKVAsA4ZxjT0RQSff4U8P4onfxgmUXqU0EYXmUjJZ7ywsis',
      'cs_live_b1iywGd1oQtNy3S8IJEf7MbobDCBHSDPyHopGZtMJN6oAIAnxFtdqgach0',
      'cs_live_b1Os2isW795CDGHUodRPiKKuyoGRlz1cjCMYb7oyWtYEhfbGX859jOGiSB',
      'cs_live_b1N6Zg1VzMoi0V05FIdT8t67nWvf76ff3kH0I2osctBamgVvfTxH5EvEuj',
      'cs_live_b1Oaj2kQehveBnGrlP7YRtdNh23RfZC1206mRzJywl9GodI96HFtqLxZ85',
      'cs_live_b11mYgwGV842Dbuyxr68gDo0fybHfIG0Zm2Kzzw9bSJQMk0ri3PijkBtd7'
    ];

    console.log(`🗑️ Marking ${stripeSessionIds.length} Stripe sessions as deleted...`);

    for (const sessionId of stripeSessionIds) {
      try {
        await client.query(
          'INSERT INTO deleted_stripe_sessions (stripe_session_id, reason) VALUES ($1, $2) ON CONFLICT (stripe_session_id) DO NOTHING',
          [sessionId, 'Manually marked as deleted to prevent re-creation']
        );
        console.log(`✅ Marked session ${sessionId} as deleted`);
      } catch (error) {
        console.log(`⚠️ Session ${sessionId} already marked as deleted or error: ${error.message}`);
      }
    }

    // Verify the sessions are marked as deleted
    const verifyQuery = `
      SELECT stripe_session_id, deleted_at, reason 
      FROM deleted_stripe_sessions 
      WHERE stripe_session_id = ANY($1)
      ORDER BY deleted_at DESC
    `;
    const verifyResult = await client.query(verifyQuery, [stripeSessionIds]);
    
    console.log('\n📋 Verification - Deleted sessions:');
    verifyResult.rows.forEach(row => {
      console.log(`  - ${row.stripe_session_id} (deleted at: ${row.deleted_at})`);
    });

    console.log(`\n✅ Successfully marked ${verifyResult.rows.length} sessions as deleted`);
    console.log('🔒 These sessions will no longer create packages when webhooks are processed');

  } catch (error) {
    console.error('❌ Error marking sessions as deleted:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the script
markSessionsAsDeleted().catch(console.error);
