-- Add attendee_limit column to classes table
ALTER TABLE classes ADD COLUMN attendee_limit INTEGER;

-- Add a comment to document the new column
COMMENT ON COLUMN classes.attendee_limit IS 'Maximum number of attendees allowed for this class. NULL means no limit.'; 