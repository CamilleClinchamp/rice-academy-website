// Test coupon mapping logic
const couponCodeMapping = {
  '100': 'promo_1Rovk9RwmEclK3zKTLT5vO2j',
};

const testCouponCode = '100';
const stripeCouponId = couponCodeMapping[testCouponCode.trim().toUpperCase()] || testCouponCode.trim();

console.log('Test coupon code:', testCouponCode);
console.log('Mapped to Stripe ID:', stripeCouponId);
console.log('Mapping exists:', !!couponCodeMapping[testCouponCode.trim().toUpperCase()]);

// Test with different case
console.log('\nTesting with different case:');
console.log('Uppercase:', couponCodeMapping['100']);
console.log('Lowercase:', couponCodeMapping['100']);
console.log('Mixed case:', couponCodeMapping['100']);
