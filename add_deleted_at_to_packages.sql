-- Add deleted_at column to packages table to prevent webhook recreation
ALTER TABLE packages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;

-- Add index for better performance when filtering deleted packages
CREATE INDEX IF NOT EXISTS idx_packages_deleted_at ON packages(deleted_at);

-- Update existing queries to exclude deleted packages
-- This ensures deleted packages don't show up in normal queries
COMMENT ON COLUMN packages.deleted_at IS 'Timestamp when package was marked as deleted. NULL means active package.';
