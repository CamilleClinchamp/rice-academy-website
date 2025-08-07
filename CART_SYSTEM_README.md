# Cart System Implementation

## Overview

This implementation solves the Stripe Checkout metadata character limit issue by storing cart data in a PostgreSQL database instead of embedding it directly in Stripe metadata.

## Problem Solved

- **Issue**: Stripe metadata fields have a 500-character limit per field
- **Problem**: When cart contains 3+ items, the JSON stringified cart data exceeds this limit
- **Solution**: Store cart data in database and reference it via `cart_id` in metadata

## Database Schema

### Carts Table

```sql
CREATE TABLE carts (
    id SERIAL PRIMARY KEY,
    cart_id TEXT UNIQUE NOT NULL,
    user_email TEXT,
    cart_data JSONB NOT NULL,
    summary TEXT,
    total_amount NUMERIC(10, 2),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours')
);
```

**Indexes:**
- `idx_carts_cart_id` on `cart_id` for fast lookups
- `idx_carts_expires_at` on `expires_at` for cleanup

## Key Functions

### 1. Cart ID Generation
```javascript
function generateCartId() {
  return 'cart_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}
```

### 2. Summary Generation
```javascript
function generateCartSummary(cartItems, userEmail) {
  // Groups items by student name and program type
  // Returns format: "Student1: Program1, 2x Program2; Student2: Program3"
  // Ensures summary is under 400 characters
}
```

### 3. Cart Data Storage
```javascript
async function saveCartData(cartId, userEmail, cartItems, summary, totalAmount) {
  // Saves cart data to database with 24-hour expiration
  // Uses UPSERT to handle duplicate cart_ids
}
```

### 4. Cart Data Retrieval
```javascript
async function getCartData(cartId) {
  // Retrieves cart data from database
  // Returns null if cart expired or not found
}
```

## Implementation Flow

### 1. Cart Purchase Creation

1. **Generate Cart ID**: Create unique identifier
2. **Generate Summary**: Create human-readable summary of cart items
3. **Save to Database**: Store full cart data with expiration
4. **Create Stripe Session**: Use cart_id and summary in metadata

```javascript
// In handleCartPurchase()
const cartId = generateCartId();
const summary = generateCartSummary(cartItems, email);
await saveCartData(cartId, email, cartItems, summary, totalAmount);

// Stripe metadata now contains:
metadata: {
  cart_id: cartId,
  user_email: email,
  summary: summary,
  // ... other essential info
}
```

### 2. Webhook Processing

1. **Check Cart Purchase**: Detect `source: 'cart_checkout'`
2. **Retrieve Cart Data**: Use `cart_id` to get full cart from database
3. **Fallback**: If database fails, try parsing `cart_items` from metadata
4. **Process Items**: Create packages for each cart item

```javascript
// In webhook handler
if (session.metadata?.source === 'cart_checkout') {
  const cartData = await getCartData(session.metadata.cart_id);
  if (cartData) {
    cartItems = cartData.cartItems;
  }
  // Process each item...
}
```

## Metadata Structure

### Before (Problematic)
```javascript
metadata: {
  cart_items: JSON.stringify(cartItems), // Could be 1000+ characters
  // ... other fields
}
```

### After (Solution)
```javascript
metadata: {
  cart_id: "cart_1703123456789_abc123def",
  user_email: "user@example.com",
  summary: "John: High Performance 4/week, Kids Camp Day Pass; Sarah: Private Lesson",
  // ... other essential fields
}
```

## Summary Generation Examples

### Input Cart Items
```javascript
[
  { studentName: "John", program: "High Performance", quantity: 1 },
  { studentName: "John", program: "Kids Camp", quantity: 2 },
  { studentName: "Sarah", program: "Private Lesson", quantity: 1 }
]
```

### Generated Summary
```
"John: High Performance, 2x Kids Camp; Sarah: Private Lesson"
```

## Error Handling

### Database Failures
- Fallback to metadata `cart_items` if database retrieval fails
- Log errors but continue processing
- Graceful degradation

### Expired Carts
- Automatic cleanup every hour
- 24-hour expiration on cart data
- Warning logs for expired cart access

## Debug Endpoints

### Check Carts
```
GET /api/debug/carts
```
Returns recent carts with their data and expiration status.

### Check Payments
```
GET /api/debug/payments
```
Returns recent payments to verify processing.

## Benefits

1. **No Character Limit Issues**: Cart data stored in database, not metadata
2. **Better Performance**: Smaller metadata payloads
3. **Data Integrity**: Full cart data preserved in database
4. **Human Readable**: Summary provides quick overview
5. **Automatic Cleanup**: Expired carts removed automatically
6. **Backward Compatibility**: Fallback to old metadata format

## Migration Notes

- Existing cart purchases using old metadata format will still work
- New cart purchases use the database system
- Gradual migration as users make new purchases
- No breaking changes to existing functionality

## Testing

### Test Cart Creation
1. Create a cart with multiple items
2. Verify cart data is saved to database
3. Check that Stripe session has `cart_id` in metadata
4. Verify summary is under 400 characters

### Test Webhook Processing
1. Complete a cart purchase
2. Verify webhook retrieves cart data from database
3. Confirm packages are created for each item
4. Check that cart data is properly processed

## Monitoring

### Key Metrics
- Cart creation success rate
- Database retrieval success rate
- Summary generation accuracy
- Expired cart cleanup count

### Logs to Watch
- `🛒 [Server] Generated cart ID:`
- `✅ Cart data saved with ID:`
- `📦 Retrieved X items from cart database`
- `🧹 Cleaned up X expired carts`

## Future Enhancements

1. **Cart Analytics**: Track popular combinations
2. **Cart Templates**: Save common cart configurations
3. **Cart Sharing**: Allow sharing cart configurations
4. **Cart Expiration**: Configurable expiration times
5. **Cart Recovery**: Email reminders for abandoned carts 