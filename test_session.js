// Use built-in fetch (available in Node.js 18+)

async function testSession() {
  const baseUrl = 'http://localhost:3000'; // Adjust this to your server URL
  
  console.log('🧪 Testing session endpoints...\n');
  
  // Test 1: Check session health
  console.log('1. Testing session health...');
  try {
    const healthResponse = await fetch(`${baseUrl}/api/session/health`);
    const healthData = await healthResponse.json();
    console.log('✅ Session health response status:', healthResponse.status);
    console.log('✅ Session store ready:', healthData.sessionStore?.ready);
    console.log('✅ Session store client:', healthData.sessionStore?.client);
    console.log('✅ Database connected:', healthData.database?.poolConnected);
    console.log('✅ Environment:', healthData.environment);
  } catch (error) {
    console.error('❌ Session health test failed:', error.message);
  }
  
  // Test 2: Check current session (should be unauthorized)
  console.log('\n2. Testing current session (should be unauthorized)...');
  try {
    const sessionResponse = await fetch(`${baseUrl}/api/check-session`, {
      credentials: 'include'
    });
    const sessionData = await sessionResponse.json();
    console.log('✅ Session check response status:', sessionResponse.status);
    console.log('✅ Logged in:', sessionData.loggedIn);
    console.log('✅ Session ID:', sessionData.sessionId);
    console.log('✅ User type:', sessionData.isAdmin ? 'Admin' : sessionData.isCoach ? 'Coach' : 'User');
  } catch (error) {
    console.error('❌ Session check test failed:', error.message);
  }
  
  // Test 3: Test session store operations
  console.log('\n3. Testing session store operations...');
  try {
    const storeResponse = await fetch(`${baseUrl}/api/session/debug/store`);
    const storeData = await storeResponse.json();
    console.log('✅ Session store test response status:', storeResponse.status);
    console.log('✅ Session store ready:', storeData.sessionStore?.ready);
    console.log('✅ Test operations:', storeData.testOperations);
  } catch (error) {
    console.error('❌ Session store test failed:', error.message);
  }
  
  // Test 4: Test session debug endpoint
  console.log('\n4. Testing session debug endpoint...');
  try {
    const debugResponse = await fetch(`${baseUrl}/api/session/debug`, {
      credentials: 'include'
    });
    const debugData = await debugResponse.json();
    console.log('✅ Session debug response status:', debugResponse.status);
    console.log('✅ Session exists:', debugData.session?.exists);
    console.log('✅ Session keys:', debugData.session?.keys);
    console.log('✅ Session store ready:', debugData.sessionStore?.ready);
  } catch (error) {
    console.error('❌ Session debug test failed:', error.message);
  }
  
  // Test 5: Test login (you'll need valid credentials)
  console.log('\n5. Testing login...');
  console.log('⚠️  This test requires valid credentials. Update the script with real credentials.');
  /*
  try {
    const loginResponse = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include',
      body: JSON.stringify({
        username: 'your_username',
        password: 'your_password'
      })
    });
    const loginData = await loginResponse.json();
    console.log('✅ Login response status:', loginResponse.status);
    console.log('✅ Login response:', loginData);
  } catch (error) {
    console.error('❌ Login test failed:', error.message);
  }
  */
  
  console.log('\n🧪 Session testing complete!');
  console.log('\n📋 Summary:');
  console.log('- Visit http://localhost:3000/debug.html for a visual debug dashboard');
  console.log('- Check server logs for detailed debugging information');
  console.log('- Monitor session store health and database connections');
}

testSession().catch(console.error); 