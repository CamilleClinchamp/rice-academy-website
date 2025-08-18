const fetch = require('node-fetch');

async function fixLatestSession() {
  const sessionId = 'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4';
  
  console.log(`🔧 Fixing missing packages for latest session: ${sessionId}`);
  
  try {
    // First, process the session
    console.log('📋 Processing session...');
    const processResponse = await fetch('https://rice-academy-website-1.onrender.com/api/test-process-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId })
    });
    
    const processResult = await processResponse.json();
    console.log('📋 Process result:', JSON.stringify(processResult, null, 2));
    
    // Then fix any missing packages
    console.log('🔧 Fixing missing packages...');
    const fixResponse = await fetch('https://rice-academy-website-1.onrender.com/api/fix-cart-packages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId })
    });
    
    const fixResult = await fixResponse.json();
    console.log('📋 Fix result:', JSON.stringify(fixResult, null, 2));
    
    if (processResponse.ok && fixResponse.ok) {
      console.log('✅ Successfully processed and fixed session');
    } else {
      console.log('❌ Some operations failed');
    }
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

// Run the fix
fixLatestSession();
