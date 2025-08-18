// Test script to verify webhook functionality
const crypto = require('crypto');

// Mock webhook secret (should match your actual webhook secret)
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_test_secret';

// Mock webhook event
const mockWebhookEvent = {
  id: 'evt_test_' + Date.now(),
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_test_' + Date.now(),
      mode: 'payment',
      customer_details: {
        email: 'test@example.com'
      },
      amount_total: 24000, // $240.00 in cents
      currency: 'usd',
      metadata: {
        cart_items: JSON.stringify([
          {
            id: Date.now() + Math.random(),
            program: 'High Performance',
            packageName: '5 Classes / Week',
            planPrice: 150.00,
            totalLessons: 5,
            studentName: 'John Doe',
            timestamp: new Date().toISOString()
          },
          {
            id: Date.now() + Math.random() + 1,
            program: 'Kids Camp',
            packageName: 'Kids Weekly Plan',
            planPrice: 90.00,
            totalLessons: 3,
            studentName: 'Jane Doe',
            timestamp: new Date().toISOString()
          }
        ]),
        source: 'cart_checkout',
        email: 'test@example.com',
        phone: '123-456-7890'
      }
    }
  }
};

// Create webhook signature
const payload = JSON.stringify(mockWebhookEvent);
const signature = crypto
  .createHmac('sha256', webhookSecret)
  .update(payload, 'utf8')
  .digest('hex');

const timestamp = Math.floor(Date.now() / 1000);
const signedPayload = `${timestamp}.${payload}`;
const webhookSignature = `t=${timestamp},v1=${signature}`;

console.log('🧪 Testing webhook functionality...');
console.log('📦 Mock webhook event:', mockWebhookEvent);
console.log('🔐 Webhook signature:', webhookSignature);

// Test webhook endpoint
async function testWebhook() {
  try {
    const response = await fetch('http://localhost:3000/api/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': webhookSignature
      },
      body: payload
    });
    
    console.log('📡 Webhook response status:', response.status);
    console.log('📡 Webhook response ok:', response.ok);
    
    if (response.ok) {
      const result = await response.json();
      console.log('✅ Webhook processed successfully:', result);
    } else {
      const error = await response.text();
      console.error('❌ Webhook failed:', error);
    }
  } catch (error) {
    console.error('❌ Webhook test error:', error);
  }
}

// Test cart checkout session creation
async function testCartCheckout() {
  try {
    const mockCartItems = [
      {
        id: Date.now() + Math.random(),
        program: 'High Performance',
        packageName: '5 Classes / Week',
        planPrice: 150.00,
        totalLessons: 5,
        studentName: 'John Doe',
        timestamp: new Date().toISOString()
      }
    ];
    
    const lineItems = [
      {
        price: 'price_1Rl07TRwmEclK3zKETgLDa8v', // 5 Classes / Week
        quantity: 1
      }
    ];
    
    const payload = {
      lineItems: lineItems,
      cartItems: mockCartItems,
      email: 'test@example.com',
      phone: '123-456-7890'
    };
    
    console.log('🛒 Testing cart checkout session creation...');
    console.log('📦 Payload:', payload);
    
    const response = await fetch('http://localhost:3000/api/create-cart-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    
    console.log('📡 Cart checkout response status:', response.status);
    console.log('📡 Cart checkout response ok:', response.ok);
    
    if (response.ok) {
      const result = await response.json();
      console.log('✅ Cart checkout session created:', result);
    } else {
      const error = await response.text();
      console.error('❌ Cart checkout failed:', error);
    }
  } catch (error) {
    console.error('❌ Cart checkout test error:', error);
  }
}

// Run tests
console.log('\n🔍 Running webhook tests...');
// testWebhook(); // Uncomment to test webhook endpoint
testCartCheckout();

console.log('\n💡 To test the actual cart checkout:');
console.log('   1. Add items to cart in booking.html');
console.log('   2. Complete checkout process');
console.log('   3. Check server logs for webhook events');
console.log('   4. Verify packages appear in parent_portal.html');
console.log('\n🔧 Troubleshooting tips:');
console.log('   - Check if Stripe webhook is configured correctly');
console.log('   - Verify webhook secret is set in environment variables');
console.log('   - Check if payment is completing successfully in Stripe');
console.log('   - Look for webhook events in Stripe dashboard'); 