-- Fix the total_lessons for the package that was created with wrong value
UPDATE packages 
SET total_lessons = 5, classes_remaining = 5
WHERE id = 142 
AND full_name = 'Tito' 
AND program = 'High Performance' 
AND package = '5 Classes / Week';

-- Also fix any other packages that might have the same issue
UPDATE packages 
SET total_lessons = CASE 
  WHEN package LIKE '%5 Classes / Week%' THEN 5
  WHEN package LIKE '%4 Classes / Week%' THEN 4
  WHEN package LIKE '%2 Classes / Week%' THEN 2
  WHEN package LIKE '%3 Classes / Week%' THEN 3
  ELSE total_lessons
END,
classes_remaining = CASE 
  WHEN package LIKE '%5 Classes / Week%' THEN 5
  WHEN package LIKE '%4 Classes / Week%' THEN 4
  WHEN package LIKE '%2 Classes / Week%' THEN 2
  WHEN package LIKE '%3 Classes / Week%' THEN 3
  ELSE classes_remaining
END
WHERE package LIKE '%Classes / Week%'; 