-- Fixed payroll query that handles the actual data structure
WITH class_attendance AS (
  SELECT 
    up.selected_date,
    up.program,
    up.coach_name,
    up.student_id,
    s.name as student_name,
    p.package as package_name,
    -- Extract payment amount from payments table (convert from cents to dollars)
    CASE 
      WHEN pay.amount IS NOT NULL THEN pay.amount / 100.0
      ELSE 0 
    END as amount_paid,
    pay.status as payment_status,
    c.id as coach_id,
    COALESCE(cr.rate_value, 90) as coach_rate,
    pay.created_at as payment_date
  FROM user_package_dates up
  JOIN packages p ON up.package_id = p.id
  JOIN students s ON up.student_id = s.id
  JOIN coaches c ON c.full_name = up.coach_name
  LEFT JOIN coach_camp_rates cr ON cr.coach_id = c.id AND cr.camp_name = up.program
  -- Join with payments using user_id (from students table) and program from metadata
  LEFT JOIN payments pay ON pay.user_id = s.user_id 
    AND pay.status = 'completed'
    AND pay.metadata->>'program' = up.program
    -- Relax the date matching - allow payments within a few days of the class
    AND pay.created_at::date BETWEEN up.selected_date - INTERVAL '7 days' AND up.selected_date + INTERVAL '7 days'
  WHERE up.selected_date BETWEEN '2025-08-01' AND '2025-08-31'
  ORDER BY up.selected_date, up.coach_name, up.program
)
SELECT 
  selected_date,
  program,
  coach_name,
  COUNT(*) as student_count,
  SUM(COALESCE(amount_paid, 0)) as total_revenue,
  coach_rate,
  SUM(COALESCE(amount_paid, 0)) * (coach_rate / 100) as coach_pay
FROM class_attendance
GROUP BY selected_date, program, coach_name, coach_rate
ORDER BY selected_date, coach_name;
