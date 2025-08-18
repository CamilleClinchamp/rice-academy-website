-- Fix packages for the latest session cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4

-- First, check what packages already exist for this session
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
WHERE stripe_payment_id = 'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4'
ORDER BY id;

-- Check if payment record exists
SELECT 
    id,
    user_id,
    stripe_session_id,
    amount,
    currency,
    status,
    created_at
FROM payments 
WHERE stripe_session_id = 'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4';

-- Find the user ID for Zachary Capone
SELECT id, full_name, email FROM users WHERE email = 'zacharycapone@gmail.com';

-- Find students for Zachary Capone
SELECT id, name, parent_id FROM students WHERE parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com');

-- Insert missing packages for this session
-- The cart items were:
-- 1. Adult Clinic - Day Pass for "zach" (1 lesson) - ALREADY EXISTS
-- 2. Kids Camp - Weekly (3/wk) for "zach" (3 lessons) - MISSING
-- 3. Private Lesson for "zach" (1 lesson) - MISSING  
-- 4. High Performance - 4 Classes / Week for "zach" (4 lessons) - MISSING

-- 2. Kids Camp for "zach"
INSERT INTO packages (
    user_id, 
    full_name, 
    program, 
    package, 
    email, 
    phone, 
    date_of_purchase, 
    total_lessons, 
    classes_remaining, 
    package_ending_date, 
    stripe_payment_id, 
    student_id, 
    account_owner_name
) VALUES (
    (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com'), -- user_id
    'zach', -- full_name
    'Kids Camp - Weekly (3/wk)', -- program
    'Kids Weekly Plan', -- package
    'zacharycapone@gmail.com', -- email
    '2142186753', -- phone
    CURRENT_DATE, -- date_of_purchase
    3, -- total_lessons
    3, -- classes_remaining
    (CURRENT_DATE + INTERVAL '1 month')::date, -- package_ending_date
    'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4', -- stripe_payment_id
    (SELECT id FROM students WHERE name = 'zach' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com')), -- student_id
    'Zachary Capone' -- account_owner_name
);

-- 3. Private Lesson for "zach"
INSERT INTO packages (
    user_id, 
    full_name, 
    program, 
    package, 
    email, 
    phone, 
    date_of_purchase, 
    total_lessons, 
    classes_remaining, 
    package_ending_date, 
    stripe_payment_id, 
    student_id, 
    account_owner_name
) VALUES (
    (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com'), -- user_id
    'zach', -- full_name
    'Private Lesson', -- program
    'Private', -- package
    'zacharycapone@gmail.com', -- email
    '2142186753', -- phone
    CURRENT_DATE, -- date_of_purchase
    1, -- total_lessons
    1, -- classes_remaining
    (CURRENT_DATE + INTERVAL '1 month')::date, -- package_ending_date
    'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4', -- stripe_payment_id
    (SELECT id FROM students WHERE name = 'zach' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com')), -- student_id
    'Zachary Capone' -- account_owner_name
);

-- 4. High Performance for "zach"
INSERT INTO packages (
    user_id, 
    full_name, 
    program, 
    package, 
    email, 
    phone, 
    date_of_purchase, 
    total_lessons, 
    classes_remaining, 
    package_ending_date, 
    stripe_payment_id, 
    student_id, 
    account_owner_name
) VALUES (
    (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com'), -- user_id
    'zach', -- full_name
    'High Performance - 4 Classes / Week', -- program
    '4 Classes / Week', -- package
    'zacharycapone@gmail.com', -- email
    '2142186753', -- phone
    CURRENT_DATE, -- date_of_purchase
    4, -- total_lessons
    4, -- classes_remaining
    (CURRENT_DATE + INTERVAL '1 month')::date, -- package_ending_date
    'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4', -- stripe_payment_id
    (SELECT id FROM students WHERE name = 'zach' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com')), -- student_id
    'Zachary Capone' -- account_owner_name
);

-- Verify all packages were created
SELECT 
    id,
    full_name,
    program,
    package,
    total_lessons,
    classes_remaining,
    stripe_payment_id
FROM packages 
WHERE stripe_payment_id = 'cs_live_b1ziGFUynYjChtgYbEO1sanS2sXIrfLnMN9AEbbU3WvKZLurOVsSIxiyf4'
ORDER BY id;
