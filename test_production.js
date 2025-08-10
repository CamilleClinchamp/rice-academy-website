// Test script for production deployment verification
const BASE_URL = 'https://www.c2tennisacademy.com';

async function testProduction() {
  console.log('🧪 Testing production deployment...\n');
  
  // Test 1: Session health
  console.log('1. Testing session health...');
  try {
    const healthResponse = await fetch(`${BASE_URL}/api/session/health`);
    const healthData = await healthResponse.json();
    console.log('✅ Session health response status:', healthResponse.status);
    console.log('✅ Session store ready:', healthData.sessionStore?.ready);
    console.log('✅ Session store client:', healthData.sessionStore?.client);
    console.log('✅ Database connected:', healthData.database?.poolConnected);
  } catch (error) {
    console.error('❌ Session health test failed:', error.message);
  }
  
  // Test 2: Session debug
  console.log('\n2. Testing session debug...');
  try {
    const debugResponse = await fetch(`${BASE_URL}/api/session/debug`);
    const debugData = await debugResponse.json();
    console.log('✅ Session debug response status:', debugResponse.status);
    console.log('✅ Session store ready:', debugData.sessionStore?.ready);
    console.log('✅ Session store client:', debugData.sessionStore?.client);
  } catch (error) {
    console.error('❌ Session debug test failed:', error.message);
  }
  
  // Test 3: Session store operations
  console.log('\n3. Testing session store operations...');
  try {
    const storeResponse = await fetch(`${BASE_URL}/api/session/debug/store`);
    const storeData = await storeResponse.json();
    console.log('✅ Session store test response status:', storeResponse.status);
    console.log('✅ Test operations:', storeData.testOperations);
  } catch (error) {
    console.error('❌ Session store test failed:', error.message);
  }
  
  // Test 4: Check session (should be unauthorized)
  console.log('\n4. Testing current session...');
  try {
    const sessionResponse = await fetch(`${BASE_URL}/api/check-session`);
    const sessionData = await sessionResponse.json();
    console.log('✅ Session check response status:', sessionResponse.status);
    console.log('✅ Logged in:', sessionData.loggedIn);
    console.log('✅ Session store ready:', sessionData.sessionStoreReady);
  } catch (error) {
    console.error('❌ Session check test failed:', error.message);
  }
  
  console.log('\n🧪 Production testing complete!');
  console.log('\n📋 Next Steps:');
  console.log('1. Try logging in at https://www.c2tennisacademy.com/login.html');
  console.log('2. Check if session persists after login');
  console.log('3. Visit https://www.c2tennisacademy.com/debug.html for monitoring');
  console.log('4. Monitor Render logs for any errors');
}

testProduction().catch(console.error); 