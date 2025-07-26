# Stripe Webhook Package Creation Implementation

## Overview

This implementation automatically creates package records in the database when a Stripe checkout session is completed. The webhook handles both `payment` and `setup` modes, ensuring packages are created for all successful payments.

## Key Features

✅ **Automatic Package Creation**: Packages are created automatically after successful Stripe payments  
✅ **Idempotency**: Prevents duplicate packages using `stripe_payment_id`  
✅ **Error Handling**: Comprehensive error handling with detailed logging  
✅ **Metadata Validation**: Validates required metadata before package creation  
✅ **Multiple Modes**: Supports both payment and setup modes  
✅ **Database Transactions**: Uses proper database transactions for data integrity  

## Webhook Implementation

### Location
The webhook handler is located in `server.js` at line 2251:
```javascript
app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
```

### Event Types Handled
- `checkout.session.completed` - Creates packages for successful payments

### Modes Supported
- `payment` - One-time payments
- `subscription` - Recurring payments  
- `setup` - Payment method setup (also creates initial packages)

## Package Table Structure

The `packages` table has the following columns:

| Column | Type | Description |
|--------|------|-------------|
| `id` | SERIAL PRIMARY KEY | Auto-incrementing package ID |
| `user_id` | INTEGER | Parent's user ID (foreign key to users table) |
| `full_name` | TEXT | Student's full name |
| `program` | TEXT | Program name (e.g., "Tennis Lessons") |
| `package` | TEXT | Package description |
| `email` | TEXT | Parent's email address |
| `phone` | TEXT | Contact phone number |
| `student_id` | INTEGER | Student ID (foreign key to students table) |
| `date_of_purchase` | TIMESTAMP | Purchase date (uses CURRENT_DATE) |
| `package_ending_date` | TIMESTAMP | Package expiration date |
| `total_lessons` | INTEGER | Total lessons in package |
| `classes_remaining` | INTEGER | Remaining lessons |
| `stripe_payment_id` | TEXT | Stripe session ID (for idempotency) |

## Required Metadata

When creating a Stripe checkout session, include these metadata fields:

```javascript
metadata: {
  studentName: 'Student Name',
  program: 'Program Name',
  email: 'parent@example.com',
  phone: '555-1234',
  selectedStudentId: '123', // Optional: Student ID if booking for child
  actualStudentName: 'Student Name', // Optional: Override student name
  packageDescription: 'Package Description', // Optional: Custom package name
  totalLessons: '10', // Optional: Number of lessons
  packageDuration: '10' // Optional: Alternative to totalLessons
}
```

## Implementation Details

### 1. Metadata Extraction
The webhook extracts metadata from the Stripe session:
```javascript
const {
  studentName,
  program,
  email: metadataEmail,
  phone: metadataPhone,
  selectedStudentId: metadataSelectedStudentId,
  actualStudentName: metadataActualStudentName,
  packageDescription: metadataPackageDescription,
  totalLessons: metadataTotalLessons
} = session.metadata || {};
```

### 2. Idempotency Check
Prevents duplicate packages using the Stripe session ID:
```javascript
const existingPackageResult = await client.query(
  'SELECT id FROM packages WHERE stripe_payment_id = $1',
  [session.id]
);
```

### 3. User Lookup
Finds the parent user by email and determines student relationships:
```javascript
const userResult = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [customerEmail]);
if (userResult.rows.length > 0) {
  parentUserId = userResult.rows[0].id;
  // Handle student linking logic
}
```

### 4. Package Creation
Inserts the package with all required fields:
```javascript
const packageInsertQuery = `
  INSERT INTO packages (
    user_id, full_name, program, package, email, phone, 
    date_of_purchase, total_lessons, classes_remaining, 
    package_ending_date, stripe_payment_id, student_id
  ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11)
  RETURNING id;
`;
```

## Error Handling

The implementation includes comprehensive error handling:

1. **Metadata Validation**: Checks for required fields before processing
2. **Database Errors**: Catches and logs database errors without breaking webhook
3. **Missing Users**: Handles cases where parent user doesn't exist
4. **Invalid Data**: Validates numeric fields and handles parsing errors

## Logging

The webhook provides detailed logging for debugging:

- ✅ Success messages with package IDs
- ❌ Error messages with details
- ℹ️ Informational messages for skipped operations
- 📋 Debug information for metadata

## Testing

### 1. Test Script
Use the provided test script to create test sessions:
```bash
node test_webhook_packages.js
```

### 2. Test Endpoint
Use the test endpoint to manually create packages:
```bash
curl -X POST http://localhost:3000/api/test/create-package \
  -H "Content-Type: application/json" \
  -d '{"sessionId": "cs_test_..."}'
```

### 3. Manual Testing
1. Create a Stripe checkout session with proper metadata
2. Complete the payment
3. Check server logs for webhook processing
4. Verify package creation in database

## Debugging

### Common Issues

1. **No packages created**
   - Check webhook signature verification
   - Verify metadata is included in Stripe session
   - Check server logs for error messages

2. **Duplicate packages**
   - Verify idempotency check is working
   - Check if `stripe_payment_id` is being set correctly

3. **Missing metadata errors**
   - Ensure all required metadata is included when creating Stripe session
   - Check metadata field names match expected format

### Debug Steps

1. **Check webhook logs**:
   ```bash
   tail -f server.log | grep "Webhook"
   ```

2. **Verify session metadata**:
   ```javascript
   const session = await stripe.checkout.sessions.retrieve('cs_test_...');
   console.log(session.metadata);
   ```

3. **Check database directly**:
   ```sql
   SELECT * FROM packages WHERE stripe_payment_id = 'cs_test_...';
   ```

## Standalone Function

A standalone function `createPackageFromStripeSession()` is available for manual package creation:

```javascript
const result = await createPackageFromStripeSession(session, client);
if (result.success) {
  console.log('Package created:', result.packageId);
} else {
  console.error('Error:', result.error);
}
```

## Security Considerations

1. **Webhook Signature Verification**: Always verify Stripe webhook signatures
2. **Database Transactions**: Use transactions for data integrity
3. **Error Handling**: Don't expose sensitive information in error responses
4. **Idempotency**: Prevent duplicate processing of the same event

## Environment Variables

Ensure these environment variables are set:
- `STRIPE_SECRET_KEY` - Your Stripe secret key
- `STRIPE_WEBHOOK_SECRET` - Your webhook endpoint secret

## Support

If you encounter issues:
1. Check the server logs for detailed error messages
2. Verify your Stripe webhook configuration
3. Test with the provided test script
4. Use the test endpoint for manual verification 