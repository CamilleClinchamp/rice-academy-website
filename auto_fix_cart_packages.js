const fetch = require('node-fetch');

async function autoFixCartPackages() {
  console.log('🔧 Auto-fixing cart packages...');
  
  // List of sessions that need fixing
  const sessionsToFix = [
    'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v',
    'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4'
  ];
  
  for (const sessionId of sessionsToFix) {
    console.log(`\n🔧 Processing session: ${sessionId}`);
    
    try {
      // First, try to process the session
      console.log('📋 Attempting to process session...');
      const processResponse = await fetch('https://rice-academy-website-1.onrender.com/api/test-process-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sessionId })
      });
      
      if (processResponse.ok) {
        console.log('✅ Session processing completed');
      } else {
        console.log('⚠️ Session processing failed, continuing with fix...');
      }
      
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
      
      if (fixResponse.ok) {
        console.log('✅ Fix completed:', fixResult.message);
        if (fixResult.createdPackages && fixResult.createdPackages.length > 0) {
          console.log('📦 Created packages:');
          fixResult.createdPackages.forEach(pkg => {
            console.log(`  - ${pkg.program} for ${pkg.studentName} (${pkg.totalLessons} lessons)`);
          });
        }
      } else {
        console.log('❌ Fix failed:', fixResult.error);
      }
      
    } catch (error) {
      console.error(`❌ Error processing session ${sessionId}:`, error);
    }
  }
  
  console.log('\n🎉 Auto-fix completed!');
}

// Run the auto-fix
autoFixCartPackages();
