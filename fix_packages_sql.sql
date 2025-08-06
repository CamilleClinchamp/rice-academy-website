-- Fix existing packages with incorrect lesson counts
-- This script will update packages that have the wrong total_lessons and classes_remaining

-- First, let's see what packages need to be fixed
SELECT 
  id, 
  program, 
  package, 
  total_lessons, 
  classes_remaining,
  full_name,
  email,
  date_of_purchase
FROM packages 
WHERE program LIKE '%High Performance%' 
   OR program LIKE '%5 Classes%'
   OR program LIKE '%4 Classes%'
   OR program LIKE '%2 Classes%'
   OR program LIKE '%Kids Camp%'
   OR program LIKE '%Adult Clinic%'
ORDER BY date_of_purchase DESC;

-- Now let's fix the High Performance packages that should have 5 lessons
UPDATE packages 
SET total_lessons = 5, 
    classes_remaining = CASE 
      WHEN classes_remaining IS NULL THEN 5
      ELSE GREATEST(0, classes_remaining + (5 - total_lessons))
    END
WHERE program LIKE '%High Performance%' 
  AND (program LIKE '%5 Classes%' OR program LIKE '%5/wk%' OR program LIKE '%5 per week%')
  AND total_lessons != 5;

-- Fix High Performance packages that should have 4 lessons
UPDATE packages 
SET total_lessons = 4, 
    classes_remaining = CASE 
      WHEN classes_remaining IS NULL THEN 4
      ELSE GREATEST(0, classes_remaining + (4 - total_lessons))
    END
WHERE program LIKE '%High Performance%' 
  AND (program LIKE '%4 Classes%' OR program LIKE '%4/wk%' OR program LIKE '%4 per week%')
  AND total_lessons != 4;

-- Fix High Performance packages that should have 2 lessons
UPDATE packages 
SET total_lessons = 2, 
    classes_remaining = CASE 
      WHEN classes_remaining IS NULL THEN 2
      ELSE GREATEST(0, classes_remaining + (2 - total_lessons))
    END
WHERE program LIKE '%High Performance%' 
  AND (program LIKE '%2 Classes%' OR program LIKE '%2/wk%' OR program LIKE '%2 per week%')
  AND total_lessons != 2;

-- Fix Kids Camp packages that should have 3 lessons
UPDATE packages 
SET total_lessons = 3, 
    classes_remaining = CASE 
      WHEN classes_remaining IS NULL THEN 3
      ELSE GREATEST(0, classes_remaining + (3 - total_lessons))
    END
WHERE program LIKE '%Kids Camp%' 
  AND (program LIKE '%Weekly%' OR program LIKE '%3/wk%' OR program LIKE '%3 per week%')
  AND total_lessons != 3;

-- Fix Adult Clinic packages that should have 1 lesson
UPDATE packages 
SET total_lessons = 1, 
    classes_remaining = CASE 
      WHEN classes_remaining IS NULL THEN 1
      ELSE GREATEST(0, classes_remaining + (1 - total_lessons))
    END
WHERE program LIKE '%Adult Clinic%' 
  AND (program LIKE '%1/wk%' OR program LIKE '%1 per week%')
  AND total_lessons != 1;

-- Show the results after the fix
SELECT 
  id, 
  program, 
  package, 
  total_lessons, 
  classes_remaining,
  full_name,
  email,
  date_of_purchase
FROM packages 
WHERE program LIKE '%High Performance%' 
   OR program LIKE '%5 Classes%'
   OR program LIKE '%4 Classes%'
   OR program LIKE '%2 Classes%'
   OR program LIKE '%Kids Camp%'
   OR program LIKE '%Adult Clinic%'
ORDER BY date_of_purchase DESC; 