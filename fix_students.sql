-- Fix all student parent_id and user_id issues
-- This script will fix all students that have missing parent_id or user_id

-- Step 1: Fix students that have user_id but no parent_id
UPDATE students 
SET parent_id = user_id 
WHERE user_id IS NOT NULL AND parent_id IS NULL;

-- Step 2: Fix students that have parent_id but no user_id  
UPDATE students 
SET user_id = parent_id 
WHERE parent_id IS NOT NULL AND user_id IS NULL;

-- Step 3: Show results
SELECT 
    'Students with user_id but no parent_id' as issue,
    COUNT(*) as count
FROM students 
WHERE user_id IS NOT NULL AND parent_id IS NULL
UNION ALL
SELECT 
    'Students with parent_id but no user_id' as issue,
    COUNT(*) as count
FROM students 
WHERE parent_id IS NOT NULL AND user_id IS NULL
UNION ALL
SELECT 
    'Students with both fields set' as issue,
    COUNT(*) as count
FROM students 
WHERE parent_id IS NOT NULL AND user_id IS NOT NULL;

-- Step 4: Show summary by user
SELECT 
    u.id as user_id,
    u.first_name,
    u.last_name,
    u.email,
    COUNT(s.id) as student_count
FROM users u
LEFT JOIN students s ON (s.parent_id = u.id OR s.user_id = u.id)
WHERE u.is_admin = false AND u.is_coach = false
GROUP BY u.id, u.first_name, u.last_name, u.email
ORDER BY u.id; 