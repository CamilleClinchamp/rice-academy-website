# Stripe Metadata Fix for Package Creation

## Problem Summary

The webhook handler for `checkout.session.completed` was expecting specific metadata fields to create packages in the database, but the `createCheckoutSession` endpoint was not passing all required fields. This caused packages to not be inserted even when payments were successful.

## Required Metadata Fields

The webhook expects these specific fields in the Stripe session metadata:

1. **`student`** - Student ID (can be null for parent bookings)
2. **`package_name`** - Name/description of the package
3. **`package_price`** - Price of the package
4. **`lesson_count`** - Number of lessons in the package
5. **`studentName`** - Name of the student/person being booked
6. **`program`** - Program type (e.g., "High Performance", "Kids Camp")
7. **`email`** - Customer email

## Changes Made

### 1. Backend Changes (`server.js`)

#### Modified `createCheckoutSession` endpoint:
- Added extraction of additional fields: `selectedStudentId`, `actualStudentName`, `totalLessons`
- Added metadata preparation logic to calculate and validate required fields
- Updated metadata object to include all webhook-required fields
- Added validation and sanitization of metadata values
- Added debug logging for metadata preparation

#### Updated webhook handler:
- Added extraction of new metadata fields: `student`, `package_name`, `package_price`, `lesson_count`
- Updated package creation logic to use the new metadata fields
- Added debug logging for webhook metadata processing
- Improved fallback logic for missing metadata

### 2. Frontend Changes

#### `booking.html`:
- Added `totalLessons` field to the Stripe payload
- Added logic to calculate `totalLessons` based on package type when a package is selected
- Enhanced package selection logic to determine lesson counts for different programs

#### `pricing.html`:
- Added `totalLessons` field to the Stripe payload for pricing page purchases

### 3. Testing Infrastructure

#### Added test endpoint (`/api/test-metadata`):
- Simulates metadata processing without creating actual Stripe sessions
- Validates that all required fields are present
- Returns detailed validation results

#### Created test page (`test_metadata.html`):
- Interactive form to test metadata processing
- Shows validation results and processed metadata
- Helps debug metadata issues

## How to Test

### 1. Test Metadata Processing

1. Start your server
2. Navigate to `http://localhost:YOUR_PORT/test_metadata.html`
3. Fill out the form with test data
4. Click "Test Metadata Processing"
5. Verify all validation checks pass (✅)

### 2. Test Complete Flow

1. Go through the booking process on `booking.html`
2. Select a package and complete the form
3. Check server logs for metadata preparation messages
4. Complete a test payment (use Stripe test mode)
5. Check server logs for webhook processing messages
6. Verify package is created in the database

### 3. Monitor Logs

Look for these log messages:

**During checkout session creation:**
```
[create-checkout-session] Metadata preparation: { studentName, program, studentId, packageName, packagePriceValue, lessonCount, email }
```

**During webhook processing:**
```
[Webhook Debug] Key metadata fields: { student, package_name, package_price, lesson_count, studentName, program, email }
✅ Webhook: Successfully created new package ID X for user email, student: name, user_id: Y, program: Z
```

## Security Improvements

1. **Input Validation**: All metadata values are validated and sanitized
2. **Type Checking**: Ensures proper data types for critical fields
3. **Fallback Values**: Provides sensible defaults for missing optional fields
4. **Error Handling**: Graceful handling of missing or invalid metadata

## Package Calculation Logic

The system now automatically calculates `totalLessons` based on package type:

- **High Performance**:
  - 2 classes/week = 8 lessons (4 weeks)
  - 4 classes/week = 16 lessons (4 weeks)
  - 5 classes/week = 20 lessons (4 weeks)
  - Day Pass = 1 lesson

- **Kids Camp**:
  - 3 classes/week = 12 lessons (4 weeks)
  - Day Pass = 1 lesson

- **Adult Clinic**: 1 lesson
- **Private Lesson**: 1 lesson

## Troubleshooting

### Package Not Created

1. Check server logs for webhook processing messages
2. Verify metadata fields are present in the webhook payload
3. Use the test metadata page to validate data processing
4. Check database for existing packages with the same `stripe_payment_id`

### Missing Metadata Fields

1. Ensure frontend is sending all required fields
2. Check that `totalLessons` is being calculated correctly
3. Verify package selection logic is working
4. Test with the metadata test endpoint

### Webhook Not Triggered

1. Verify Stripe webhook endpoint is configured correctly
2. Check webhook signature verification
3. Ensure webhook URL is accessible from Stripe
4. Test with Stripe CLI webhook forwarding

## Files Modified

- `server.js` - Backend logic and webhook handling
- `booking.html` - Frontend booking form
- `pricing.html` - Frontend pricing page
- `test_metadata.html` - Test page (new)
- `STRIPE_METADATA_FIX_README.md` - This documentation (new)

## Next Steps

1. Test the complete flow with real payments
2. Monitor webhook processing in production
3. Set up alerts for failed package creation
4. Consider adding retry logic for failed webhook processing
5. Implement webhook idempotency checks if not already present 