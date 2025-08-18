-- Check packages for the new session
SELECT 
    id,
    full_name,
    program,
    package,
    total_lessons,
    classes_remaining,
    stripe_payment_id,
    date_of_purchase
FROM packages 
WHERE stripe_payment_id = 'cs_live_b13KTneoFhTrJNk3WzAI9v3OxQUsQ8TgEsMENF5rAq439RiyylPHHMITHq'
ORDER BY id;

-- Check all packages for Zachary Capone to see what exists
SELECT 
    id,
    full_name,
    program,
    package,
    total_lessons,
    classes_remaining,
    stripe_payment_id,
    date_of_purchase
FROM packages 
WHERE full_name LIKE '%Zachary%' OR full_name LIKE '%zach%'
ORDER BY date_of_purchase DESC, id DESC;

-- Check payments table for this session
SELECT 
    id,
    user_id,
    stripe_session_id,
    amount,
    currency,
    status,
    created_at
FROM payments 
WHERE stripe_session_id = 'cs_live_b13KTneoFhTrJNk3WzAI9v3OxQUsQ8TgEsMENF5rAq439RiyylPHHMITHq';
