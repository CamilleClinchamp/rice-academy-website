// Test script to verify booking fixes
const fetch = require('node-fetch');

async function testBookingFixes() {
  console.log('🔍 Testing booking fixes...');
  
  // Test 1: Check if the server is running
  try {
    const response = await fetch('http://localhost:3001/api/parent/student-remaining-lessons/155?package_id=782', {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    console.log('🔍 Test 1 - API Response Status:', response.status);
    console.log('🔍 Test 1 - API Response Text:', await response.text());
    
    if (response.status === 403) {
      console.log('❌ Test 1 FAILED: Still getting 403 Forbidden');
    } else if (response.status === 200) {
      console.log('✅ Test 1 PASSED: API endpoint working');
    } else {
      console.log('⚠️ Test 1 UNKNOWN: Unexpected status code');
    }
  } catch (error) {
    console.log('❌ Test 1 ERROR:', error.message);
  }
  
  // Test 2: Check booked classes endpoint
  try {
    const response = await fetch('http://localhost:3001/api/parent/booked-classes?filter=upcoming', {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    console.log('🔍 Test 2 - Booked Classes API Response Status:', response.status);
    console.log('🔍 Test 2 - Booked Classes API Response Text:', await response.text());
    
    if (response.status === 403) {
      console.log('❌ Test 2 FAILED: Still getting 403 Forbidden');
    } else if (response.status === 200) {
      console.log('✅ Test 2 PASSED: Booked classes API endpoint working');
    } else {
      console.log('⚠️ Test 2 UNKNOWN: Unexpected status code');
    }
  } catch (error) {
    console.log('❌ Test 2 ERROR:', error.message);
  }
  
  console.log('🔍 Testing completed');
}

testBookingFixes();
