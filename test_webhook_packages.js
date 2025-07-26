const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// Test function to create a Stripe session with metadata
async function createTestSession() {
  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: {
            name: 'Test Package',
            description: 'Test package for webhook verification',
          },
          unit_amount: 5000, // $50.00
        },
        quantity: 1,
      }],
      success_url: 'http://localhost:3000/success.html?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: 'http://localhost:3000/cancel.html',
      metadata: {
        studentName: 'Test Student',
        program: 'Tennis Lessons',
        coach: 'John Doe',
        date: '2024-01-15',
        time: '10:00 AM',
        email: 'test@example.com',
        phone: '555-1234',
        amount: '50.00',
        selectedStudentId: '123',
        actualStudentName: 'Test Student',
        packageId: 'test-package-1',
        packagePrice: '50.00',
        packageDescription: 'Test Tennis Package',
        packageDuration: '10',
        totalLessons: '10'
      }
    });

    console.log('✅ Test session created:', session.id);
    console.log('📋 Session metadata:', JSON.stringify(session.metadata, null, 2));
    return session;
  } catch (error) {
    console.error('❌ Error creating test session:', error);
    throw error;
  }
}

// Test function to simulate webhook event
async function simulateWebhookEvent(sessionId) {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    
    // Simulate the webhook event structure
    const event = {
      type: 'checkout.session.completed',
      data: {
        object: session
      }
    };

    console.log('🔄 Simulating webhook event for session:', sessionId);
    console.log('📋 Event type:', event.type);
    console.log('📋 Session mode:', session.mode);
    console.log('📋 Session metadata:', JSON.stringify(session.metadata, null, 2));
    
    return event;
  } catch (error) {
    console.error('❌ Error retrieving session:', error);
    throw error;
  }
}

// Main test function
async function runTest() {
  try {
    console.log('🚀 Starting webhook package creation test...\n');
    
    // Step 1: Create a test session
    console.log('Step 1: Creating test Stripe session...');
    const session = await createTestSession();
    
    // Step 2: Simulate webhook event
    console.log('\nStep 2: Simulating webhook event...');
    const event = await simulateWebhookEvent(session.id);
    
    console.log('\n✅ Test completed successfully!');
    console.log('\n📝 Next steps:');
    console.log('1. Check your server logs for webhook processing');
    console.log('2. Verify package was created in database');
    console.log('3. Use the test endpoint: POST /api/test/create-package with sessionId:', session.id);
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

// Run the test if this file is executed directly
if (require.main === module) {
  runTest();
}

module.exports = {
  createTestSession,
  simulateWebhookEvent,
  runTest
}; 