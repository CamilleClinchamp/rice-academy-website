const express = require('express');
const Stripe = require('stripe');

// Test script to verify webhook endpoint
async function testWebhook() {
  const stripe = Stripe(process.env.STRIPE_TEST_SECRET_KEY);
  
  try {
    // Create a test checkout session
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: 'Test Product',
            },
            unit_amount: 2000, // $20.00
          },
          quantity: 1,
        },
      ],
      mode: 'payment',
      success_url: 'https://example.com/success',
      cancel_url: 'https://example.com/cancel',
      metadata: {
        studentName: 'Test Student',
        program: 'Test Program',
        email: 'test@example.com'
      }
    });

    console.log('✅ Test checkout session created:', session.id);
    console.log('📋 Session details:', {
      id: session.id,
      mode: session.mode,
      amount_total: session.amount_total,
      metadata: session.metadata
    });

    // Simulate webhook event
    const event = {
      id: 'evt_test_webhook',
      type: 'checkout.session.completed',
      data: {
        object: session
      }
    };

    console.log('\n🔔 Simulating webhook event...');
    console.log('Event type:', event.type);
    console.log('Session ID:', event.data.object.id);

    // You can now test this in Stripe Dashboard by:
    // 1. Going to Webhooks in your Stripe Dashboard
    // 2. Clicking "Send test webhook"
    // 3. Selecting "checkout.session.completed"
    // 4. Using the session ID above: 'cs_test_...'
    
    console.log('\n📝 To test in Stripe Dashboard:');
    console.log('1. Go to Webhooks in your Stripe Dashboard');
    console.log('2. Click "Send test webhook"');
    console.log('3. Select "checkout.session.completed"');
    console.log(`4. Use session ID: ${session.id}`);
    console.log('5. Your webhook URL should be: https://your-domain.com/api/webhook');

  } catch (error) {
    console.error('❌ Error creating test session:', error.message);
  }
}

// Run the test if this file is executed directly
if (require.main === module) {
  require('dotenv').config();
  testWebhook();
}

module.exports = { testWebhook }; 