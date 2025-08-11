-- Add location column to classes table
ALTER TABLE classes ADD COLUMN location VARCHAR(255);

-- Add a comment to document the column
COMMENT ON COLUMN classes.location IS 'Location where the class will be held (e.g., Court 1, Main Courts, etc.)';

-- Update existing records with a default location if needed
-- UPDATE classes SET location = 'Main Courts' WHERE location IS NULL; 