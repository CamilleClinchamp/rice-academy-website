const axios = require('axios');

// Configuration
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const TEST_SESSION_ID = process.env.TEST_SESSION_ID;

async function testWebhookHealth() {
  console.log('🔍 Testing webhook health...');
  try {
    const response = await axios.get(`${BASE_URL}/api/webhook/health`);
    console.log('✅ Webhook health check:', response.data);
    return response.data;
  } catch (error) {
    console.error('❌ Webhook health check failed:', error.response?.data || error.message);
    return null;
  }
}

async function validateSession(sessionId) {
  console.log(`🔍 Validating session: ${sessionId}`);
  try {
    const response = await axios.post(`${BASE_URL}/api/webhook/validate`, {
      sessionId: sessionId
    });
    console.log('✅ Session validation:', response.data);
    return response.data;
  } catch (error) {
    console.error('❌ Session validation failed:', error.response?.data || error.message);
    return null;
  }
}

async function testPackageCreation(sessionId) {
  console.log(`🔍 Testing package creation for session: ${sessionId}`);
  try {
    const response = await axios.post(`${BASE_URL}/api/test-create-package`, {
      sessionId: sessionId
    });
    console.log('✅ Package creation test:', response.data);
    return response.data;
  } catch (error) {
    console.error('❌ Package creation test failed:', error.response?.data || error.message);
    return null;
  }
}

async function checkExistingPackages() {
  console.log('🔍 Checking existing packages...');
  try {
    const response = await axios.get(`${BASE_URL}/api/packages`);
    console.log(`✅ Found ${response.data.length} existing packages`);
    return response.data;
  } catch (error) {
    console.error('❌ Failed to fetch packages:', error.response?.data || error.message);
    return null;
  }
}

async function runTests() {
  console.log('🚀 Starting webhook tests...\n');

  // Test 1: Health check
  const health = await testWebhookHealth();
  if (!health) {
    console.log('❌ Health check failed. Stopping tests.');
    return;
  }

  // Test 2: Check existing packages
  await checkExistingPackages();

  // Test 3: Validate session if provided
  if (TEST_SESSION_ID) {
    const validation = await validateSession(TEST_SESSION_ID);
    if (validation) {
      console.log('\n📊 Validation Summary:');
      console.log(`- Session ID: ${validation.sessionId}`);
      console.log(`- Status: ${validation.status}`);
      console.log(`- Customer Email: ${validation.customerEmail}`);
      console.log(`- Required Fields Present: ${validation.allRequiredPresent}`);
      console.log(`- Missing Fields:`, Object.entries(validation.requiredFields)
        .filter(([key, present]) => !present)
        .map(([key]) => key)
      );
    }

    // Test 4: Test package creation
    await testPackageCreation(TEST_SESSION_ID);
  } else {
    console.log('\n⚠️ No TEST_SESSION_ID provided. Skipping session-specific tests.');
    console.log('To test with a session, set the TEST_SESSION_ID environment variable.');
  }

  console.log('\n✅ Tests completed!');
}

// Run tests if this file is executed directly
if (require.main === module) {
  runTests().catch(console.error);
}

module.exports = {
  testWebhookHealth,
  validateSession,
  testPackageCreation,
  checkExistingPackages,
  runTests
}; 