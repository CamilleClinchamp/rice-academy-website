-- Check Morgan Goldthwaite's package information
SELECT 
    id,
    user_id,
    full_name,
    program,
    total_lessons,
    used_lessons,
    (total_lessons - used_lessons) as remaining_lessons,
    package_ending_date,
    created_at
FROM packages 
WHERE full_name ILIKE '%Morgan%Goldthwaite%' 
AND program ILIKE '%private%'
ORDER BY created_at DESC;
