// Test script to manually trigger webhook processing for debugging
const fetch = require('node-fetch');

async function testWebhookProcessing() {
  const sessionId = 'cs_live_b1NYCs3QfrF8iLiOOduuF9EwjsRdNYkLrYVU7zz7X0Pz4abbwY6lV71GOK';
  
  console.log('🔧 Testing webhook processing for session:', sessionId);
  
  try {
    const response = await fetch('https://rice-academy-website-1.onrender.com/api/test/create-package', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ sessionId })
    });
    
    const result = await response.json();
    
    console.log('📋 Response status:', response.status);
    console.log('📋 Response body:', JSON.stringify(result, null, 2));
    
    if (response.ok) {
      console.log('✅ Webhook processing completed successfully');
    } else {
      console.log('❌ Webhook processing failed');
    }
    
  } catch (error) {
    console.error('❌ Error testing webhook processing:', error);
  }
}

// Run the test
testWebhookProcessing();
