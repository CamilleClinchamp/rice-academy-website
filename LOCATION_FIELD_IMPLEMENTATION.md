# Location Field Implementation Guide

This guide explains how to add a location field to your tennis academy classes system.

## Overview

The location field allows you to specify where each class will be held (e.g., "Court 1", "Main Courts", "Indoor Facility", etc.).

## Files Modified

1. **Database**: Added `location` column to `classes` table
2. **Server**: Updated API endpoints to handle location field
3. **Frontend**: Updated calendar form and event display

## Step-by-Step Implementation

### 1. Database Migration

Run the SQL migration to add the location column:

```sql
-- Add location column to classes table
ALTER TABLE classes ADD COLUMN location VARCHAR(255);

-- Add a comment to document the column
COMMENT ON COLUMN classes.location IS 'Location where the class will be held (e.g., Court 1, Main Courts, etc.)';
```

**Or use the provided migration script:**

1. Update the database credentials in `run_migration.js`
2. Run: `node run_migration.js`

### 2. Updated Table Structure

After migration, your `classes` table will have this structure:

```sql
\d classes
                                       Table "public.classes"
   Column   |           Type           | Collation | Nullable |               Default               
------------+--------------------------+-----------+----------+-------------------------------------
 id         | integer                  |           | not null | nextval('classes_id_seq'::regclass)
 type       | character varying(50)    |           | not null | 
 date       | date                     |           | not null | 
 start_time | time without time zone   |           | not null | 
 end_time   | time without time zone   |           | not null | 
 students   | text                     |           |          | 
 notes      | text                     |           |          | 
 created_at | timestamp with time zone |           |          | CURRENT_TIMESTAMP
 updated_at | timestamp with time zone |           |          | CURRENT_TIMESTAMP
 coach_ids  | text                     |           |          | 
 location   | character varying(255)   |           |          | 
```

### 3. API Changes

The following API endpoints have been updated to handle the location field:

- `POST /api/classes` - Now accepts `location` in request body
- `PUT /api/classes/:id` - Now accepts `location` in request body
- `GET /api/classes` - Now returns `location` field in response

### 4. Frontend Changes

#### Form Updates
- Added location input field to the create/edit class modal
- Location field is optional and accepts free text
- Placeholder text suggests common locations like "Court 1, Main Courts, etc."

#### Event Display Updates
- Location information is now shown in event details modal
- Location appears between Coach and Students information
- Mobile event display also includes location information

#### Edit Functionality
- When editing an existing class, the location field is populated with current value
- Location field is properly saved when updating classes

## Usage Examples

### Creating a Class with Location
```javascript
const classData = {
  type: "High Performance",
  date: "2024-01-15",
  start_time: "14:00",
  end_time: "16:00",
  location: "Court 1",
  coach_ids: [1, 2],
  students: "John Doe, Jane Smith",
  notes: "Focus on serve technique"
};
```

### Common Location Values
- "Court 1"
- "Court 2" 
- "Main Courts"
- "Indoor Facility"
- "Practice Courts"
- "Center Court"
- "Back Courts"

## Testing

1. **Create a new class** with location information
2. **Edit an existing class** to add/update location
3. **View class details** to verify location is displayed
4. **Test on mobile** to ensure location appears in mobile event view

## Backward Compatibility

- Existing classes without location will show "No location specified"
- The location field is optional, so existing functionality remains unchanged
- API responses include location field (null for existing records)

## Troubleshooting

### Database Issues
- Ensure you have proper database permissions to alter tables
- Check that the migration script uses correct database credentials
- Verify the column was added: `\d classes` in psql

### API Issues
- Restart your server after making changes to server.js
- Check server logs for any SQL errors
- Verify API endpoints are returning location field

### Frontend Issues
- Clear browser cache if changes don't appear
- Check browser console for JavaScript errors
- Verify form submission includes location field

## Future Enhancements

Consider these potential improvements:

1. **Location Dropdown**: Predefined list of common locations
2. **Location Validation**: Ensure locations are valid tennis court references
3. **Location-based Filtering**: Filter calendar by specific locations
4. **Location Capacity**: Track how many students can fit in each location
5. **Location Availability**: Check for location conflicts when scheduling

## Support

If you encounter any issues during implementation, check:
1. Database connection and permissions
2. Server logs for error messages
3. Browser console for JavaScript errors
4. Network tab for API request/response issues 