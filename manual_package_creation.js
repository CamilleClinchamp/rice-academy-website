// Manual package creation for the failed session
const https = require('https');

// The cart items from your session metadata
const cartItems = [
  {
    p: "High Performance - 5 Classes / Week",
    n: "5 Classes / Week", 
    pr: 150,
    t: 5,
    s: "Zachary Capone"
  },
  {
    p: "Kids Camp - Weekly (3/wk)",
    n: "Kids Weekly Plan",
    pr: 90,
    t: 3,
    s: "Zachary Capone"
  },
  {
    p: "Adult Clinic - Day Pass",
    n: "Adult Clinic",
    pr: 25,
    t: 1,
    s: "Zachary Capone"
  },
  {
    p: "Private Lesson",
    n: "Private",
    pr: 80,
    t: 1,
    s: "Zachary Capone"
  }
];

// Transform to the expected format
const transformedItems = cartItems.map(item => ({
  program: item.p,
  packageName: item.n,
  planPrice: item.pr,
  totalLessons: item.t,
  studentName: item.s
}));

console.log('📦 Transformed cart items:');
transformedItems.forEach((item, index) => {
  console.log(`  ${index + 1}. ${item.program} - ${item.packageName} - $${item.planPrice} - ${item.totalLessons} lessons - ${item.studentName}`);
});

// Create packages manually
async function createPackagesManually() {
  const sessionId = 'cs_live_b1NYCs3QfrF8iLiOOduuF9EwjsRdNYkLrYVU7zz7X0Pz4abbwY6lV71GOK';
  const customerEmail = 'zacharycapone@gmail.com';
  const customerPhone = '2142186753';
  
  console.log('\n🔧 Creating packages manually for session:', sessionId);
  console.log('📧 Customer email:', customerEmail);
  console.log('📱 Customer phone:', customerPhone);
  
  for (let i = 0; i < transformedItems.length; i++) {
    const item = transformedItems[i];
    console.log(`\n📦 Creating package ${i + 1}/${transformedItems.length}: ${item.program}`);
    
    // Create package data
    const packageData = {
      sessionId: sessionId,
      customerEmail: customerEmail,
      customerPhone: customerPhone,
      program: item.program,
      packageName: item.packageName,
      planPrice: item.planPrice,
      totalLessons: item.totalLessons,
      studentName: item.studentName
    };
    
    console.log('📋 Package data:', packageData);
    
    // You would need to implement the actual database insertion here
    // For now, just log what would be created
    console.log(`✅ Would create package: ${item.program} for ${item.studentName} with ${item.totalLessons} lessons`);
  }
  
  console.log('\n🎯 Manual package creation summary:');
  console.log(`   - Session ID: ${sessionId}`);
  console.log(`   - Customer: ${customerEmail}`);
  console.log(`   - Total packages: ${transformedItems.length}`);
  console.log(`   - Total lessons: ${transformedItems.reduce((sum, item) => sum + item.totalLessons, 0)}`);
}

createPackagesManually();
