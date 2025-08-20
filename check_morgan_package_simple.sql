-- Check Morgan Goldthwaite's package information (only existing columns)
SELECT 
    id,
    user_id,
    full_name,
    program,
    total_lessons,
    classes_remaining,
    package_ending_date
FROM packages 
WHERE full_name ILIKE '%Morgan%Goldthwaite%' 
AND program ILIKE '%private%'
ORDER BY id DESC;
