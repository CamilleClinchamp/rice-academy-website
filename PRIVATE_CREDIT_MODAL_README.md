# Private Credit Modal Implementation

## Overview

This implementation adds a new modal specifically for users with private credits in the parent portal. When a user with private credits selects a private lesson, they will see a specialized modal that allows them to:

1. Select a coach from the coaches table
2. Choose their preferred date and time
3. Select a location from predefined options or specify a preferred location
4. Add special requirements (optional)

## Features

### Modal Components

1. **Coach Selection**: Dropdown populated from the `coaches` table
2. **Date Selection**: Date picker with minimum date set to today
3. **Time Selection**: Dropdown with common time slots (9 AM - 6 PM)
4. **Location Selection**: 
   - Predefined locations from the `locations` table
   - Option to specify a preferred location
5. **Special Requirements**: Optional text area for additional notes

### Logic Flow

1. User selects a private lesson class
2. System checks if user has private credits (packages with "private" in the program name)
3. If user has private credits → Show new private credit modal
4. If user doesn't have private credits → Show existing private lesson modal
5. User fills out the form and submits
6. Request is saved to `private_credit_requests` table

## Database Changes

### New Table: `private_credit_requests`

```sql
CREATE TABLE private_credit_requests (
    id SERIAL PRIMARY KEY,
    student_id INTEGER REFERENCES students(id),
    package_id INTEGER REFERENCES packages(id),
    coach VARCHAR(255) NOT NULL,
    preferred_date DATE NOT NULL,
    preferred_time VARCHAR(50) NOT NULL,
    location VARCHAR(500) NOT NULL,
    special_requirements TEXT,
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);
```

### API Endpoints

1. **GET /api/coaches** - Modified to allow parent access
2. **POST /api/submit-private-credit-request** - New endpoint for submitting requests

## Files Modified

### Frontend (parent_portal.html)
- Added new modal HTML structure
- Added JavaScript functions for modal management
- Modified private lesson detection logic
- Added coach dropdown population
- Added location selection logic

### Backend (server.js)
- Modified `/api/coaches` to allow parent access
- Added `/api/submit-private-credit-request` endpoint

### Database
- Created `create_private_credit_requests_table.sql` migration

## Testing

A test file `test_private_credit_modal.html` has been created to verify the modal functionality independently.

## Usage

1. **For Users with Private Credits**:
   - Select any private lesson class
   - Modal will automatically show the private credit form
   - Fill out coach, date, time, and location preferences
   - Submit request

2. **For Users without Private Credits**:
   - Select any private lesson class
   - Original private lesson modal will show
   - Standard booking flow continues

## Implementation Details

### Credit Detection Logic

```javascript
const hasPrivateCredits = userPackagesData.some(pkg => {
    const hasCredits = calculateRemainingLessons(pkg) > 0;
    const isPrivateProgram = pkg.program && pkg.program.toLowerCase().includes('private');
    return hasCredits && isPrivateProgram;
});
```

### Modal Trigger Logic

```javascript
if (classType.toLowerCase().includes('private')) {
    if (hasPrivateCredits) {
        showPrivateCreditModal();
    } else {
        showPrivateLessonModal();
    }
}
```

## Future Enhancements

1. **Admin Interface**: Add admin panel to manage private credit requests
2. **Email Notifications**: Send confirmation emails to users
3. **Calendar Integration**: Show pending requests in calendar view
4. **Status Updates**: Allow users to track request status
5. **Bulk Processing**: Allow admins to approve/reject multiple requests

## Notes

- The implementation preserves all existing functionality for users without private credits
- The old private lesson modal remains unchanged for backward compatibility
- All form validations ensure required fields are completed
- The modal includes proper error handling and user feedback
