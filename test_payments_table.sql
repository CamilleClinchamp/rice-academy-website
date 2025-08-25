-- Test 1: Check if payments table exists and its structure
SELECT column_name, data_type, is_nullable 
FROM information_schema.columns 
WHERE table_name = 'payments'
ORDER BY ordinal_position;

-- Test 2: Check if there's any data in payments table
SELECT COUNT(*) as total_payments FROM payments;

-- Test 3: Sample payments data
SELECT 
  id,
  stripe_payment_intent_id,
  customer_id,
  package_id,
  amount_paid,
  payment_status,
  created_at
FROM payments 
LIMIT 5;

-- Test 4: Check if we can join payments with user_package_dates
SELECT 
  up.selected_date,
  up.program,
  up.coach_name,
  up.student_id,
  pay.amount_paid,
  pay.payment_status
FROM user_package_dates up
LEFT JOIN payments pay ON pay.package_id = up.package_id 
  AND pay.customer_id = up.student_id
WHERE up.selected_date BETWEEN '2025-08-01' AND '2025-08-31'
LIMIT 10;
