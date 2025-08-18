const fetch = require('node-fetch');

async function testCartDebug() {
  // Test with the latest session that had cart items
  const sessionId = 'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4';
  
  console.log(`🔧 Testing cart processing with debug for session: ${sessionId}`);
  
  try {
    const response = await fetch('https://rice-academy-website-1.onrender.com/api/test-process-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId })
    });
    
    const result = await response.json();
    console.log('📋 Test result:', JSON.stringify(result, null, 2));
    
    if (response.ok) {
      console.log('✅ Session processed successfully');
    } else {
      console.log('❌ Session processing failed');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

// Run the test
testCartDebug();
