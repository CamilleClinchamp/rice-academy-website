-- Verify all packages for the new session
SELECT 
    p.id,
    p.full_name,
    p.program,
    p.package,
    p.total_lessons,
    p.classes_remaining,
    p.stripe_payment_id,
    p.date_of_purchase,
    p.student_id,
    s.name as student_name,
    u.full_name as account_owner
FROM packages p
LEFT JOIN students s ON p.student_id = s.id
LEFT JOIN users u ON p.user_id = u.id
WHERE p.stripe_payment_id = 'cs_live_b13KTneoFhTrJNk3WzAI9v3OxQUsQ8TgEsMENF5rAq439RiyylPHHMITHq'
ORDER BY p.id;

-- Check total packages for Zachary Capone
SELECT 
    COUNT(*) as total_packages,
    SUM(total_lessons) as total_lessons_purchased,
    SUM(classes_remaining) as total_lessons_remaining
FROM packages 
WHERE full_name LIKE '%Zachary%' OR full_name LIKE '%zach%'
AND stripe_payment_id = 'cs_live_b13KTneoFhTrJNk3WzAI9v3OxQUsQ8TgEsMENF5rAq439RiyylPHHMITHq';

-- Check students table for Zachary Capone
SELECT 
    s.id,
    s.name,
    s.parent_id,
    u.full_name as parent_name,
    u.email as parent_email
FROM students s
JOIN users u ON s.parent_id = u.id
WHERE s.name LIKE '%Zachary%' OR s.name LIKE '%zach%'
ORDER BY s.id;
