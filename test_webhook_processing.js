// Test script to manually trigger webhook processing for debugging
const fetch = require('node-fetch');

// Test the webhook processing for the specific session
async function testWebhookProcessing() {
  const sessionId = 'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v';
  
  console.log(`🔧 Testing webhook processing for session: ${sessionId}`);
  
  try {
    const response = await fetch('http://localhost:3000/api/test-process-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId })
    });
    
    const result = await response.json();
    console.log('📋 Test result:', result);
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

// Run the test
testWebhookProcessing();
