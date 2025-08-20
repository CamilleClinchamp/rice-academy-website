-- Check Morgan Goldthwaite's package information (using correct column names)
SELECT 
    id,
    user_id,
    full_name,
    program,
    total_lessons,
    classes_remaining,
    package_ending_date,
    created_at
FROM packages 
WHERE full_name ILIKE '%Morgan%Goldthwaite%' 
AND program ILIKE '%private%'
ORDER BY created_at DESC;
