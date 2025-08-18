const fetch = require('node-fetch');

async function testNewSession() {
  const sessionId = 'cs_live_b13KTneoFhTrJNk3WzAI9v3OxQUsQ8TgEsMENF5rAq439RiyylPHHMITHq';
  
  console.log(`🔧 Testing webhook processing for new session: ${sessionId}`);
  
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
testNewSession();
