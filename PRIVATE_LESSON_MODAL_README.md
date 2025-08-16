# Private Lesson Modal Implementation

## Overview
This implementation adds an enhanced private lesson booking modal to the parent portal. When a user with a private lesson package clicks on a date in the calendar, a modal appears allowing them to schedule a private lesson with specific details.

## Features

### Enhanced Modal Interface
- **Coach Selection**: Dropdown populated from the coaches table
- **Date Selection**: Pre-filled with the clicked date, minimum date set to today
- **Time Selection**: Dropdown with available time slots
- **Location Selection**: 
  - Dropdown with locations from the locations table
  - Option to request a custom location
- **Special Requirements**: Text area for additional notes

### Database Integration
- **Coaches Table**: Fetches available coaches via `/api/coaches`
- **Locations Table**: Fetches available locations via `/api/locations`
- **Custom Locations**: Users can request custom locations not in the database

### Smart Detection
- Automatically detects if user has a private lesson package with remaining credits
- Shows private lesson modal only for users with appropriate packages
- Falls back to regular class selection modal for other users

## Database Schema

### Locations Table
```sql
CREATE TABLE IF NOT EXISTS locations (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    address TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

### Default Locations
- Grapevine High School - 3223 Mustang Dr, Grapevine, TX 76051
- Colleyville Middle School - 1100 Bogart Dr, Colleyville, TX 76034
- Colleyville City Park - 5201 Bransford Rd, Colleyville, TX 76034

## API Endpoints

### GET /api/coaches
Returns all available coaches from the coaches table.

### GET /api/locations
Returns all available locations from the locations table.

### POST /api/submit-private-lesson-request
Submits a private lesson request with the following payload:
```json
{
  "studentId": 123,
  "packageId": 456,
  "coach": "Coach Name",
  "preferredDate": "2025-01-15",
  "preferredTime": "2:00 PM",
  "location": "Grapevine High School",
  "isCustomLocation": false,
  "specialRequirements": "Focus on backhand"
}
```

## Implementation Details

### Frontend Changes
1. **Enhanced Modal**: Updated `privateLessonModal` in `parent_portal.html`
2. **Smart Detection**: Added `checkForPrivateLessonPackage()` function
3. **Dynamic Loading**: Added functions to load coaches and locations
4. **Custom Location Toggle**: Added checkbox to switch between predefined and custom locations

### Backend Changes
1. **API Endpoints**: Added `/api/coaches` and `/api/locations` endpoints
2. **Database Setup**: Added `ensureLocationsTable()` function to create locations table automatically
3. **Default Data**: Automatically inserts default locations on server startup

### Calendar Integration
- Modified `handleNewCalendarDateClick()` to detect private lesson packages
- Shows private lesson modal for users with appropriate packages
- Maintains existing functionality for regular class booking

## Testing

### Test File
Use `test_private_lesson_modal.html` to test the API endpoints:
1. Test Coaches API: Verifies `/api/coaches` endpoint
2. Test Locations API: Verifies `/api/locations` endpoint

### Manual Testing
1. Ensure you have a private lesson package with remaining credits
2. Navigate to parent portal
3. Click on any date in the calendar
4. Verify the private lesson modal appears with all fields populated
5. Test the custom location toggle functionality
6. Submit a request and verify it's processed correctly

## Files Modified
- `parent_portal.html`: Enhanced modal and calendar integration
- `server.js`: Added API endpoints and database setup
- `create_locations_table.sql`: SQL script for locations table
- `test_private_lesson_modal.html`: Test file for API endpoints
- `PRIVATE_LESSON_MODAL_README.md`: This documentation

## Future Enhancements
- Add validation for coach availability
- Implement real-time coach scheduling
- Add email notifications for approved requests
- Include pricing information in the modal
- Add recurring lesson scheduling options
