-- Check the structure of the packages table
SELECT column_name, data_type, is_nullable
FROM information_schema.columns 
WHERE table_name = 'packages' 
ORDER BY ordinal_position;

-- Check Morgan Goldthwaite's package information (without used_lessons column)
SELECT 
    id,
    user_id,
    full_name,
    program,
    total_lessons,
    package_ending_date,
    created_at
FROM packages 
WHERE full_name ILIKE '%Morgan%Goldthwaite%' 
AND program ILIKE '%private%'
ORDER BY created_at DESC;
