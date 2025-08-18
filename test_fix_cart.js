const fetch = require('node-fetch');

async function testFixCartPackages() {
  const sessionId = 'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v';
  
  console.log(`🔧 Testing fix for missing cart packages for session: ${sessionId}`);
  
  try {
    const response = await fetch('https://rice-academy-website-1.onrender.com/api/fix-cart-packages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId })
    });
    
    const result = await response.json();
    console.log('📋 Fix result:', JSON.stringify(result, null, 2));
    
    if (response.ok) {
      console.log('✅ Fix completed successfully');
    } else {
      console.log('❌ Fix failed');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

// Run the test
testFixCartPackages();
