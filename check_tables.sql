-- Check what tables exist in the database
SELECT table_name 
FROM information_schema.tables 
WHERE table_schema = 'public' 
AND table_name LIKE '%package%' OR table_name LIKE '%date%' OR table_name LIKE '%booking%'
ORDER BY table_name;

-- Also check for any tables with 'user' in the name
SELECT table_name 
FROM information_schema.tables 
WHERE table_schema = 'public' 
AND table_name LIKE '%user%'
ORDER BY table_name;
