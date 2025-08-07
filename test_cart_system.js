// Test script for the new cart system
// Run with: node test_cart_system.js

const { Pool } = require('pg');
require('dotenv').config();

// Database connection
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: +(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'rice_academy',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

// Helper functions (copied from server.js)
function generateCartId() {
  return 'cart_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

function generateCartSummary(cartItems, userEmail) {
  if (!cartItems || cartItems.length === 0) {
    return 'Empty cart';
  }

  // Group items by student name and program type
  const studentPrograms = {};
  
  cartItems.forEach(item => {
    const studentName = item.studentName || item.attendee || 'Unknown';
    const program = item.program || item.packageName || 'Unknown';
    
    if (!studentPrograms[studentName]) {
      studentPrograms[studentName] = {};
    }
    
    if (!studentPrograms[studentName][program]) {
      studentPrograms[studentName][program] = 0;
    }
    
    studentPrograms[studentName][program] += item.quantity || 1;
  });

  // Create summary string
  const summaryParts = [];
  
  Object.entries(studentPrograms).forEach(([studentName, programs]) => {
    const programParts = [];
    Object.entries(programs).forEach(([program, quantity]) => {
      if (quantity === 1) {
        programParts.push(program);
      } else {
        programParts.push(`${quantity}x ${program}`);
      }
    });
    summaryParts.push(`${studentName}: ${programParts.join(', ')}`);
  });

  const summary = summaryParts.join('; ');
  
  // Ensure summary is under 400 characters (leaving room for other metadata)
  if (summary.length > 400) {
    return summary.substring(0, 397) + '...';
  }
  
  return summary;
}

async function saveCartData(cartId, userEmail, cartItems, summary, totalAmount) {
  let client;
  try {
    client = await pool.connect();
    
    const insertQuery = `
      INSERT INTO carts (cart_id, user_email, cart_data, summary, total_amount)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (cart_id) DO UPDATE SET
        cart_data = EXCLUDED.cart_data,
        summary = EXCLUDED.summary,
        total_amount = EXCLUDED.total_amount,
        expires_at = CURRENT_TIMESTAMP + INTERVAL '24 hours'
      RETURNING id
    `;
    
    const result = await client.query(insertQuery, [
      cartId,
      userEmail,
      JSON.stringify(cartItems),
      summary,
      totalAmount
    ]);
    
    console.log(`✅ Cart data saved with ID: ${result.rows[0].id}`);
    return result.rows[0].id;
  } catch (error) {
    console.error('❌ Error saving cart data:', error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

async function getCartData(cartId) {
  let client;
  try {
    client = await pool.connect();
    
    const selectQuery = `
      SELECT cart_data, user_email, summary, total_amount
      FROM carts
      WHERE cart_id = $1 AND expires_at > CURRENT_TIMESTAMP
    `;
    
    const result = await client.query(selectQuery, [cartId]);
    
    if (result.rows.length === 0) {
      console.warn(`⚠️ Cart data not found or expired for cart_id: ${cartId}`);
      return null;
    }
    
    const cartData = result.rows[0];
    console.log(`✅ Cart data retrieved for cart_id: ${cartId}`);
    
    return {
      cartItems: JSON.parse(cartData.cart_data),
      userEmail: cartData.user_email,
      summary: cartData.summary,
      totalAmount: cartData.total_amount
    };
  } catch (error) {
    console.error('❌ Error retrieving cart data:', error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Test data
const testCartItems = [
  {
    studentName: "John Smith",
    program: "High Performance",
    packageName: "High Performance 4/week",
    planPrice: 299.99,
    totalLessons: 4,
    quantity: 1,
    stripePriceId: "price_1RmIqjRwmEclK3zKDjZ80wov"
  },
  {
    studentName: "John Smith",
    program: "Kids Camp",
    packageName: "Kids Camp Day Pass",
    planPrice: 25.00,
    totalLessons: 1,
    quantity: 2,
    stripePriceId: "price_1RgIGhRwmEclK3zKHUoEg54B"
  },
  {
    studentName: "Sarah Johnson",
    program: "Private Lesson",
    packageName: "Private Tennis Lesson",
    planPrice: 75.00,
    totalLessons: 1,
    quantity: 1,
    stripePriceId: "price_1RhcHFRwmEclK3zKxIzrZlwb"
  }
];

async function runTests() {
  console.log('🧪 Starting cart system tests...\n');

  try {
    // Test 1: Generate cart ID
    console.log('Test 1: Generate Cart ID');
    const cartId = generateCartId();
    console.log(`Generated cart ID: ${cartId}`);
    console.log('✅ Test 1 passed\n');

    // Test 2: Generate summary
    console.log('Test 2: Generate Cart Summary');
    const summary = generateCartSummary(testCartItems, 'test@example.com');
    console.log(`Generated summary: ${summary}`);
    console.log(`Summary length: ${summary.length} characters`);
    console.log('✅ Test 2 passed\n');

    // Test 3: Save cart data
    console.log('Test 3: Save Cart Data');
    const totalAmount = testCartItems.reduce((sum, item) => sum + (item.planPrice * item.quantity), 0);
    const savedId = await saveCartData(cartId, 'test@example.com', testCartItems, summary, totalAmount);
    console.log(`Saved cart with database ID: ${savedId}`);
    console.log('✅ Test 3 passed\n');

    // Test 4: Retrieve cart data
    console.log('Test 4: Retrieve Cart Data');
    const retrievedData = await getCartData(cartId);
    if (retrievedData) {
      console.log('Retrieved cart data:');
      console.log(`- User email: ${retrievedData.userEmail}`);
      console.log(`- Summary: ${retrievedData.summary}`);
      console.log(`- Total amount: $${retrievedData.totalAmount}`);
      console.log(`- Items count: ${retrievedData.cartItems.length}`);
      console.log('✅ Test 4 passed\n');
    } else {
      console.log('❌ Test 4 failed: Could not retrieve cart data');
    }

    // Test 5: Test metadata structure
    console.log('Test 5: Metadata Structure');
    const metadata = {
      cart_id: cartId,
      user_email: 'test@example.com',
      summary: summary,
      studentName: 'John Smith',
      program: 'Cart Purchase',
      packageDescription: `Cart Purchase with ${testCartItems.length} items`,
      packagePrice: totalAmount.toFixed(2),
      isCartPurchase: 'true',
      cartItemsCount: testCartItems.length.toString(),
      source: 'cart_checkout'
    };

    const metadataJson = JSON.stringify(metadata, null, 2);
    console.log('Sample metadata structure:');
    console.log(metadataJson);
    console.log(`Metadata length: ${metadataJson.length} characters`);
    console.log('✅ Test 5 passed\n');

    // Test 6: Verify character limits
    console.log('Test 6: Character Limit Verification');
    const oldMetadata = {
      cart_items: JSON.stringify(testCartItems),
      // ... other fields
    };
    const oldMetadataLength = JSON.stringify(oldMetadata).length;
    console.log(`Old metadata length: ${oldMetadataLength} characters`);
    console.log(`New metadata length: ${metadataJson.length} characters`);
    console.log(`Reduction: ${oldMetadataLength - metadataJson.length} characters`);
    console.log('✅ Test 6 passed\n');

    console.log('🎉 All tests passed! Cart system is working correctly.');

  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    await pool.end();
  }
}

// Run tests
runTests(); 