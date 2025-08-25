-- Test query for payroll data - replace the date range as needed
WITH class_attendance AS (
  SELECT 
    up.selected_date,
    up.program,
    up.coach_name,
    up.student_id,
    s.first_name || ' ' || s.last_name as student_name,
    p.package as package_name,
    pay.amount_paid,
    pay.payment_status,
    c.id as coach_id,
    COALESCE(cr.rate_value, 90) as coach_rate,
    pay.created_at as payment_date
  FROM user_package_dates up
  JOIN packages p ON up.package_id = p.id
  JOIN students s ON up.student_id = s.id
  JOIN coaches c ON c.full_name = up.coach_name
  LEFT JOIN coach_camp_rates cr ON cr.coach_id = c.id AND cr.camp_name = up.program
  LEFT JOIN payments pay ON pay.package_id = up.package_id 
    AND pay.payment_status = 'succeeded'
    AND pay.customer_id = up.student_id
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
