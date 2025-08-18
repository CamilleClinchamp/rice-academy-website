// Simple test to debug session data
const https = require('https');

function makeRequest(data) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(data);
    
    const options = {
      hostname: 'rice-academy-website-1.onrender.com',
      port: 443,
      path: '/api/test/create-package',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          const response = JSON.parse(body);
          resolve(response);
        } catch (e) {
          resolve({ raw: body });
        }
      });
    });

    req.on('error', (e) => {
      reject(e);
    });

    req.write(postData);
    req.end();
  });
}

async function testSession() {
  const sessionId = 'cs_live_b1NYCs3QfrF8iLiOOduuF9EwjsRdNYkLrYVU7zz7X0Pz4abbwY6lV71GOK';
  
  console.log('🔧 Testing session:', sessionId);
  
  try {
    const response = await makeRequest({ sessionId });
    console.log('📋 Response:', JSON.stringify(response, null, 2));
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testSession();
