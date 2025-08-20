-- Check for Teresa Scott's user package dates
-- Run these queries in your database to investigate the phantom booking

-- 1. First, let's find Teresa Scott in the users table
SELECT 
    id as user_id,
    full_name,
    email,
    created_at
FROM users 
WHERE full_name ILIKE '%Teresa%Scott%' 
   OR email ILIKE '%teresa%scott%';

-- 2. Check if Teresa Scott has any packages
SELECT 
    p.id as package_id,
    p.full_name as student_name,
    p.email,
    p.program,
    p.package,
    p.total_lessons,
    p.classes_remaining,
    p.created_at
FROM packages p
WHERE p.full_name ILIKE '%Teresa%Scott%' 
   OR p.email ILIKE '%teresa%scott%'
ORDER BY p.created_at DESC;

-- 3. Check for any user_package_dates entries for Teresa Scott's packages
SELECT 
    upd.id,
    upd.package_id,
    upd.selected_date,
    upd.created_at,
    p.full_name as student_name,
    p.email,
    p.program
FROM user_package_dates upd
JOIN packages p ON upd.package_id = p.id
WHERE p.full_name ILIKE '%Teresa%Scott%' 
   OR p.email ILIKE '%teresa%scott%'
ORDER BY upd.selected_date DESC;

-- 4. Check for any classes on August 30, 2025 (the phantom booking date)
SELECT 
    id,
    type,
    date,
    start_time,
    location,
    students,
    coach_ids,
    created_at
FROM classes 
WHERE date = '2025-08-30'
ORDER BY start_time;

-- 5. Check if there are any orphaned user_package_dates entries
SELECT 
    upd.id,
    upd.package_id,
    upd.selected_date,
    upd.created_at,
    CASE 
        WHEN p.id IS NULL THEN 'ORPHANED - Package not found'
        ELSE p.full_name
    END as package_status
FROM user_package_dates upd
LEFT JOIN packages p ON upd.package_id = p.id
WHERE p.id IS NULL
ORDER BY upd.selected_date DESC;

-- 6. Check for any recent user_package_dates entries (last 30 days)
SELECT 
    upd.id,
    upd.package_id,
    upd.selected_date,
    upd.created_at,
    p.full_name as student_name,
    p.email
FROM user_package_dates upd
LEFT JOIN packages p ON upd.package_id = p.id
WHERE upd.created_at >= NOW() - INTERVAL '30 days'
ORDER BY upd.created_at DESC;

-- ==========================================
-- MANUAL INSERT QUERIES (if needed)
-- ==========================================

-- If you need to manually insert a user_package_dates entry for Teresa Scott:
-- (Replace the values with actual data from your database)

/*
-- First, find the correct package_id for Teresa Scott
SELECT id, full_name, email, program FROM packages 
WHERE full_name ILIKE '%Teresa%Scott%' 
   OR email ILIKE '%teresa%scott%';

-- Then insert the user_package_dates entry
INSERT INTO user_package_dates (package_id, selected_date, created_at) 
VALUES (
    (SELECT id FROM packages WHERE full_name = 'Teresa Scott' LIMIT 1), -- Replace with actual package_id
    '2025-08-30', -- The date you want to book
    NOW()
);

-- To delete a phantom booking (if found):
-- DELETE FROM user_package_dates 
-- WHERE package_id = [package_id] AND selected_date = '2025-08-30';
*/

-- ==========================================
-- CLEANUP QUERIES (if needed)
-- ==========================================

-- Remove any orphaned user_package_dates entries (packages that don't exist)
/*
DELETE FROM user_package_dates 
WHERE package_id NOT IN (SELECT id FROM packages);
*/

-- Remove specific phantom booking for Teresa Scott (if found)
/*
DELETE FROM user_package_dates 
WHERE package_id IN (
    SELECT p.id 
    FROM packages p 
    WHERE p.full_name ILIKE '%Teresa%Scott%' 
       OR p.email ILIKE '%teresa%scott%'
) 
AND selected_date = '2025-08-30';
*/
