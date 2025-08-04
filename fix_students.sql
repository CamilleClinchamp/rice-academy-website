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

-- Step 4: Show summary by user (fixed to remove is_coach column reference)
SELECT 
    u.id as user_id,
    u.first_name,
    u.last_name,
    u.email,
    COUNT(s.id) as student_count
FROM users u
LEFT JOIN students s ON (s.parent_id = u.id OR s.user_id = u.id)
WHERE u.is_admin = false
GROUP BY u.id, u.first_name, u.last_name, u.email
ORDER BY u.id;

-- Step 5: Show detailed student information
SELECT 
    s.id as student_id,
    s.name as student_name,
    s.parent_id,
    s.user_id,
    s.relationship,
    u1.first_name as parent_first_name,
    u1.last_name as parent_last_name,
    u1.email as parent_email,
    u2.first_name as user_first_name,
    u2.last_name as user_last_name,
    u2.email as user_email
FROM students s
LEFT JOIN users u1 ON s.parent_id = u1.id
LEFT JOIN users u2 ON s.user_id = u2.id
ORDER BY s.id; 