# Stripe Webhook Testing & Troubleshooting Guide

## Overview

This guide helps you verify and test your Stripe webhook implementation to ensure payments are correctly processed and packages are created in your PostgreSQL database.

## Webhook Endpoints

### 1. Main Webhook Endpoint
- **URL**: `/api/webhook`
- **Method**: POST
- **Purpose**: Handles Stripe webhook events, specifically `checkout.session.completed`

### 2. Health Check Endpoint
- **URL**: `/api/webhook/health`
- **Method**: GET
- **Purpose**: Verify webhook configuration and Stripe setup

### 3. Session Validation Endpoint
- **URL**: `/api/webhook/validate`
- **Method**: POST
- **Purpose**: Validate a Stripe session's metadata before processing

### 4. Test Package Creation Endpoint
- **URL**: `/api/test-create-package`
- **Method**: POST
- **Purpose**: Manually create a package from an existing Stripe session

## Testing Your Webhook

### Prerequisites

1. **Environment Variables**: Ensure these are set:
   ```bash
   STRIPE_WEBHOOK_SECRET=whsec_your_webhook_secret
   STRIPE_TEST_SECRET_KEY=sk_test_...
   STRIPE_SECRET_KEY=sk_live_...
   STRIPE_ENV=test  # or 'live'
   ```

2. **Database**: Ensure your PostgreSQL database is running and accessible

### Step 1: Health Check

Test if your webhook is properly configured:

```bash
curl http://localhost:3000/api/webhook/health
```

Expected response:
```json
{
  "status": "ok",
  "webhook_secret_configured": true,
  "stripe_environment": "test",
  "stripe_secret_configured": true,
  "stripe_initialized": true,
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

### Step 2: Create a Test Checkout Session

Use the Stripe CLI or your frontend to create a test checkout session with proper metadata:

```javascript
const session = await stripe.checkout.sessions.create({
  payment_method_types: ['card'],
  line_items: [{
    price_data: {
      currency: 'usd',
      product_data: {
        name: 'Test Tennis Lesson',
      },
      unit_amount: 5000, // $50.00
    },
    quantity: 1,
  }],
  mode: 'payment',
  success_url: 'https://your-domain.com/success',
  cancel_url: 'https://your-domain.com/cancel',
  metadata: {
    studentName: 'John Doe',
    program: 'Private Lesson',
    email: 'john@example.com',
    phone: '+1234567890',
    package_name: 'Private Lesson Package',
    lesson_count: '1',
    totalLessons: '1'
  }
});
```

### Step 3: Validate Session Metadata

Before processing, validate the session metadata:

```bash
curl -X POST http://localhost:3000/api/webhook/validate \
  -H "Content-Type: application/json" \
  -d '{"sessionId": "cs_test_your_session_id"}'
```

### Step 4: Test Package Creation

Manually test package creation:

```bash
curl -X POST http://localhost:3000/api/test-create-package \
  -H "Content-Type: application/json" \
  -d '{"sessionId": "cs_test_your_session_id"}'
```

### Step 5: Using the Test Script

Use the provided test script for comprehensive testing:

```bash
# Install axios if not already installed
npm install axios

# Run tests with a session ID
TEST_SESSION_ID=cs_test_your_session_id node test_webhook.js

# Or set the base URL for a different environment
BASE_URL=https://your-domain.com TEST_SESSION_ID=cs_test_your_session_id node test_webhook.js
```

## Stripe CLI Testing

### Install Stripe CLI

```bash
# macOS
brew install stripe/stripe-cli/stripe

# Windows
# Download from https://github.com/stripe/stripe-cli/releases

# Linux
# Download from https://github.com/stripe/stripe-cli/releases
```

### Login and Forward Webhooks

```bash
# Login to Stripe
stripe login

# Forward webhooks to your local server
stripe listen --forward-to localhost:3000/api/webhook

# This will give you a webhook secret to use
```

### Send Test Webhook

```bash
# Send a test checkout.session.completed event
stripe trigger checkout.session.completed
```

## Common Issues & Solutions

### 1. Webhook Signature Verification Failed

**Symptoms**: `Webhook signature verification failed` error

**Solutions**:
- Ensure `STRIPE_WEBHOOK_SECRET` is correctly set
- Verify the webhook secret matches your Stripe dashboard
- Check that the webhook endpoint uses `express.raw()` middleware

### 2. Missing Required Metadata

**Symptoms**: Package creation fails with "Missing required metadata" error

**Solutions**:
- Ensure your checkout session includes all required metadata
- Check that metadata keys match exactly (case-sensitive)
- Verify metadata is being passed correctly from your frontend

### 3. Database Connection Issues

**Symptoms**: Database errors during package creation

**Solutions**:
- Verify PostgreSQL connection string
- Check database permissions
- Ensure all required tables exist

### 4. Duplicate Package Creation

**Symptoms**: Multiple packages created for the same session

**Solutions**:
- The webhook includes idempotency checks using `stripe_payment_id`
- Verify the `packages` table has the `stripe_payment_id` column
- Check that the webhook isn't being called multiple times

## Required Metadata Fields

Your checkout session must include these metadata fields:

```javascript
metadata: {
  studentName: 'Student Name',        // Required
  program: 'Program Name',            // Required
  email: 'customer@email.com',        // Required
  phone: '+1234567890',               // Optional
  package_name: 'Package Name',       // Optional
  lesson_count: '1',                  // Optional
  totalLessons: '1'                   // Optional
}
```

## Database Schema

The webhook creates records in these tables:

### `packages` Table
- `id`: Primary key
- `user_id`: Foreign key to users table
- `full_name`: Student name
- `program`: Program name
- `package`: Package description
- `email`: Customer email
- `phone`: Customer phone
- `date_of_purchase`: Purchase date
- `total_lessons`: Total lessons in package
- `classes_remaining`: Remaining lessons
- `package_ending_date`: Package expiration date
- `stripe_payment_id`: Stripe session ID (for idempotency)
- `student_id`: Foreign key to students table

### `payments` Table
- `id`: Primary key
- `user_id`: Foreign key to users table
- `stripe_session_id`: Stripe session ID
- `amount`: Payment amount
- `currency`: Payment currency
- `status`: Payment status
- `metadata`: JSON metadata from session

## Monitoring & Logging

The webhook includes comprehensive logging:

- Session processing start/end
- Metadata extraction
- Database operations
- Error details with stack traces

Check your server logs for these log messages:
- `🎯 Processing checkout.session.completed`
- `📊 Extracted metadata`
- `📦 Package created with ID`
- `✅ Successfully processed checkout session`

## Production Deployment

### Environment Variables
```bash
STRIPE_WEBHOOK_SECRET=whsec_live_your_webhook_secret
STRIPE_SECRET_KEY=sk_live_your_secret_key
STRIPE_ENV=live
```

### Webhook URL
Set your webhook URL in Stripe Dashboard to:
```
https://your-domain.com/api/webhook
```

### SSL/TLS
Ensure your production server uses HTTPS, as Stripe requires secure webhook endpoints.

## Support

If you encounter issues:

1. Check the server logs for detailed error messages
2. Use the validation endpoints to test session metadata
3. Verify your Stripe webhook configuration in the dashboard
4. Test with the provided test script
5. Ensure all environment variables are correctly set 