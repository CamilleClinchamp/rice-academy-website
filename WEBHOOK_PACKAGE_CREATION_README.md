# Stripe Webhook Package Creation Fix

## Overview
This update ensures that after every successful Stripe payment, a new row is inserted into the packages table with all required fields, so that `/api/parent/my-packages` returns the correct data for the parent portal.

## Changes Made

### 1. Database Schema Updates
Added new columns to the `packages` table:
- `user_id` - Links to the parent user in the users table
- `classes_remaining` - Tracks remaining classes (initially set equal to total_lessons)
- `stripe_payment_id` - Stores the Stripe session ID for reference

### 2. Webhook Handler Updates
Updated the Stripe webhook handler (`/webhook` in server.js) to:

#### Extract Required Metadata
- `user_id` - Looked up by email in the users table
- `student_name` - From metadata (e.g., studentName)
- `program` - From metadata (e.g., program)
- `packageDescription` - From metadata or fallback to program
- `total_lessons` - From metadata (e.g., packageDuration or totalLessons)
- `classes_remaining` - Set equal to total_lessons at creation
- `package_ending_date` - Set to 1 month from now
- `stripe_payment_id` - Set to the Stripe session ID
- `email` - From metadata or session
- `phone` - From metadata or session

#### Validation Logic
- Check for required metadata before creating packages
- Log warnings and skip package creation if metadata is missing
- Check for existing packages to avoid duplicates

#### Package Creation
- Insert new package row with all required fields
- Handle both payment mode and setup mode
- Support for both parent bookings and linked student bookings

### 3. Metadata Extraction
Added support for new metadata fields:
- `totalLessons` - Number of lessons in the package
- `packageDescription` - Description of the package
- Enhanced fallback logic for determining total lessons

## Testing

### Test File
Created `test_webhook_packages.js` with tests for:
- Package creation on successful webhook
- Duplicate prevention
- Missing metadata handling

### Running Tests
```bash
npm test test_webhook_packages.js
```

## Example Webhook Event
```json
{
  "type": "checkout.session.completed",
  "data": {
    "object": {
      "id": "cs_test_session_id",
      "mode": "payment",
      "customer_details": {
        "email": "parent@example.com"
      },
      "amount_total": 5000,
      "metadata": {
        "studentName": "John Doe",
        "program": "Tennis Private Lesson",
        "coach": "Coach Smith",
        "date": "2024-01-15",
        "time": "10:00 AM",
        "email": "parent@example.com",
        "phone": "555-1234",
        "amount": "50.00",
        "selectedStudentId": "123",
        "actualStudentName": "John Doe",
        "packageDescription": "Private Tennis Lesson Package",
        "packageDuration": "1",
        "totalLessons": "1"
      }
    }
  }
}
```

## Result
After a successful payment, a package row will be created with:
- `user_id`: Parent's user ID (looked up by email)
- `full_name`: Student's name
- `program`: Program name
- `package`: Package description
- `email`: Parent's email
- `phone`: Contact phone
- `total_lessons`: Number of lessons purchased
- `classes_remaining`: Same as total_lessons initially
- `package_ending_date`: 1 month from purchase date
- `stripe_payment_id`: Stripe session ID
- `student_id`: Linked student ID (if applicable)

## Verification
1. Make a payment through the booking flow
2. Check that a new row appears in the packages table
3. Verify `/api/parent/my-packages` returns the new package for the parent
4. Confirm all required fields are populated correctly 