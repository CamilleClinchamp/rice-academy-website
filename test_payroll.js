// Test file for payroll API endpoints
// Note: This test requires Node.js 18+ for built-in fetch support
// If using older Node.js, install node-fetch: npm install node-fetch

const BASE_URL = 'http://localhost:3000'; // Adjust if your server runs on a different port

async function testPayrollAPI() {
  console.log('🧪 Testing Payroll API Endpoints...\n');

  // Test 1: Payroll Data API
  console.log('1. Testing /api/payroll-data...');
  try {
    const response = await fetch(`${BASE_URL}/api/payroll-data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: '2025-01-01',
        endDate: '2025-01-31'
      })
    });

    if (response.ok) {
      const data = await response.json();
      console.log('✅ Payroll data API successful');
      console.log('📊 Summary:');
      console.log(`   - Total Revenue: $${data.totalRevenue?.toFixed(2) || '0.00'}`);
      console.log(`   - Total Payroll: $${data.totalPayroll?.toFixed(2) || '0.00'}`);
      console.log(`   - Total Classes: ${data.totalClasses || 0}`);
      console.log(`   - Coaches: ${data.coaches?.length || 0}`);
      console.log(`   - Weeks: ${Object.keys(data.weeks || {}).length}`);
    } else {
      console.log(`❌ Payroll data API failed: ${response.status} ${response.statusText}`);
    }
  } catch (error) {
    console.log(`❌ Payroll data API error: ${error.message}`);
  }

  console.log('\n2. Testing /api/update-coach-rate...');
  try {
    const response = await fetch(`${BASE_URL}/api/update-coach-rate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        coachId: 1,
        program: 'Kids Camp',
        rate: 85.5
      })
    });

    if (response.ok) {
      const data = await response.json();
      console.log('✅ Update coach rate API successful');
      console.log(`   - Message: ${data.message}`);
    } else {
      console.log(`❌ Update coach rate API failed: ${response.status} ${response.statusText}`);
    }
  } catch (error) {
    console.log(`❌ Update coach rate API error: ${error.message}`);
  }

  console.log('\n🎉 Payroll API testing completed!');
}

// Run the test
testPayrollAPI().catch(console.error);
