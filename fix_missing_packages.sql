-- Fix missing packages for cart purchase session cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v

-- First, let's see what packages already exist for this session
SELECT 
    id,
    full_name,
    program,
    package,
    total_lessons,
    classes_remaining,
    stripe_payment_id
FROM packages 
WHERE stripe_payment_id = 'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v';

-- Find the user ID for Zachary Capone
SELECT id, full_name, email FROM users WHERE email = 'zacharycapone@gmail.com';

-- Find or create students for Zachary Capone
SELECT id, name, parent_id FROM students WHERE parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com');

-- Insert missing packages
-- Note: Replace USER_ID with the actual user ID from the query above
-- Note: Replace STUDENT_ID_1, STUDENT_ID_2 with actual student IDs or create new ones

-- 1. Private Lesson for "zach"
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
    'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v', -- stripe_payment_id
    COALESCE(
        (SELECT id FROM students WHERE name = 'zach' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com')),
        (SELECT id FROM students WHERE name = 'Zachary Capone' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com'))
    ), -- student_id
    'Zachary Capone' -- account_owner_name
);

-- 2. Kids Camp for Zachary Capone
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
    'Zachary Capone', -- full_name
    'Kids Camp - Weekly (3/wk)', -- program
    'Kids Weekly Plan', -- package
    'zacharycapone@gmail.com', -- email
    '2142186753', -- phone
    CURRENT_DATE, -- date_of_purchase
    3, -- total_lessons
    3, -- classes_remaining
    (CURRENT_DATE + INTERVAL '1 month')::date, -- package_ending_date
    'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v', -- stripe_payment_id
    (SELECT id FROM students WHERE name = 'Zachary Capone' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com')), -- student_id
    'Zachary Capone' -- account_owner_name
);

-- 3. Adult Clinic for Zachary Capone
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
    'Zachary Capone', -- full_name
    'Adult Clinic - Day Pass', -- program
    'Adult Clinic', -- package
    'zacharycapone@gmail.com', -- email
    '2142186753', -- phone
    CURRENT_DATE, -- date_of_purchase
    1, -- total_lessons
    1, -- classes_remaining
    (CURRENT_DATE + INTERVAL '1 month')::date, -- package_ending_date
    'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v', -- stripe_payment_id
    (SELECT id FROM students WHERE name = 'Zachary Capone' AND parent_id = (SELECT id FROM users WHERE email = 'zacharycapone@gmail.com')), -- student_id
    'Zachary Capone' -- account_owner_name
);

-- Verify the packages were created
SELECT 
    id,
    full_name,
    program,
    package,
    total_lessons,
    classes_remaining,
    stripe_payment_id
FROM packages 
WHERE stripe_payment_id = 'cs_live_b1YBZ6naxY4BN2VokUsmnjvDSDxQ2L1kFbRY52hH6rDpRuXcJovMW2d08v'
ORDER BY id;
