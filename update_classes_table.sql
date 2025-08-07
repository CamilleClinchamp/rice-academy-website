-- Migration script to update classes table for multiple coaches support

-- Step 1: Add the new coach_ids column
ALTER TABLE classes ADD COLUMN coach_ids TEXT;

-- Step 2: Migrate existing coach_id data to coach_ids
UPDATE classes 
SET coach_ids = CASE 
    WHEN coach_id IS NOT NULL THEN '[' || coach_id || ']'
    ELSE NULL 
END;

-- Step 3: Drop the old coach_id column and its foreign key constraint
ALTER TABLE classes DROP CONSTRAINT classes_coach_id_fkey;
ALTER TABLE classes DROP COLUMN coach_id;

-- Step 4: Verify the migration
SELECT id, type, date, coach_ids FROM classes LIMIT 5; 