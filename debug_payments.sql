-- Debug query to see what's in payments metadata
SELECT 
  id,
  user_id,
  amount,
  status,
  created_at::date as payment_date,
  metadata->>'program' as program_from_metadata,
  metadata->>'student' as student_from_metadata,
  metadata->>'amount' as amount_from_metadata
FROM payments 
WHERE status = 'completed'
  AND created_at::date BETWEEN '2025-08-01' AND '2025-08-31'
ORDER BY created_at;

-- Also check what programs exist in user_package_dates
SELECT DISTINCT program 
FROM user_package_dates 
WHERE selected_date BETWEEN '2025-08-01' AND '2025-08-31'
ORDER BY program;
