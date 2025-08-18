const fetch = require('node-fetch');

async function testCartWebhook() {
  // Create a mock session with cart items
  const mockSession = {
    id: 'test_cart_session_' + Date.now(),
    metadata: {
      cart_items: '[{"p":"High Performance - 4 Classes / Week","n":"4 Classes / Week","pr":136,"t":4,"s":"zach"},{"p":"Private Lesson","n":"Private","pr":80,"t":1,"s":"zach"}]',
      email: 'zacharycapone@gmail.com',
      phone: '2142186753',
      source: 'cart_checkout'
    },
    customer_details: {
      email: 'zacharycapone@gmail.com',
      name: 'zach'
    },
    amount_total: 0,
    currency: 'usd',
    payment_status: 'paid',
    status: 'complete'
  };
  
  console.log('🔧 Testing cart webhook processing with mock session');
  console.log('📋 Mock session:', JSON.stringify(mockSession, null, 2));
  
  try {
    const response = await fetch('https://rice-academy-website-1.onrender.com/api/test-process-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ 
        sessionId: mockSession.id,
        mockSession: mockSession 
      })
    });
    
    const result = await response.json();
    console.log('📋 Test result:', JSON.stringify(result, null, 2));
    
    if (response.ok) {
      console.log('✅ Cart webhook processing completed');
    } else {
      console.log('❌ Cart webhook processing failed');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

// Run the test
testCartWebhook();
