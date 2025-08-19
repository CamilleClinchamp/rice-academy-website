# Coach Payroll Management System

## Overview

The Coach Payroll Management System is a comprehensive solution for tracking coach earnings based on class attendance and program types. It provides detailed weekly breakdowns, attendance analytics, and flexible rate management.

## Features

### 🎯 Core Functionality
- **Weekly Payroll Breakdown**: View coach earnings by week (1st, 2nd, 3rd, 4th week of month)
- **Attendance Tracking**: Monitor class attendance and calculate revenue per class
- **Rate Management**: Set and adjust coach rates per program type
- **Revenue Analytics**: Track total revenue, payroll costs, and profit margins
- **Export Capabilities**: Export payroll data to CSV format

### 📊 Dashboard Features
- **Summary Cards**: Quick overview of total revenue, payroll, classes, and average attendance
- **Interactive Week Tabs**: Click to view detailed class information for each week
- **Coach Payroll Table**: Comprehensive breakdown of each coach's earnings
- **Class Details**: Detailed view of individual class attendance and revenue

## Database Schema

### Key Tables Used
- `user_package_dates`: Contains class attendance data
- `packages`: Contains revenue information
- `coaches`: Coach information
- `coach_camp_rates`: Coach rate settings per program

### Rate Structure
- **Default Rate**: 90% of class revenue goes to coaches
- **Customizable**: Rates can be adjusted per coach and program
- **Rate Types**: Percentage-based (0-100%)

## API Endpoints

### 1. Payroll Data API
```
POST /api/payroll-data
```

**Request Body:**
```json
{
  "startDate": "2025-01-01",
  "endDate": "2025-01-31"
}
```

**Response:**
```json
{
  "totalRevenue": 15000.00,
  "totalPayroll": 13500.00,
  "totalClasses": 45,
  "avgAttendance": 8.5,
  "weeks": {
    "1": {
      "classes": [...],
      "totalRevenue": 3750.00,
      "totalClasses": 12
    },
    // ... weeks 2-4
  },
  "coaches": [
    {
      "id": 1,
      "name": "John Smith",
      "program": "Kids Camp",
      "rate": 90.0,
      "weeks": {
        "1": {"classes": 5, "totalPay": 750.00},
        // ... weeks 2-4
      }
    }
  ]
}
```

### 2. Update Coach Rate API
```
POST /api/update-coach-rate
```

**Request Body:**
```json
{
  "coachId": 1,
  "program": "Kids Camp",
  "rate": 85.5
}
```

**Response:**
```json
{
  "success": true,
  "message": "Coach rate updated successfully"
}
```

## Usage Instructions

### Accessing the Payroll System

1. **From Admin Dashboard**: Navigate to Admin → Coach Payroll
2. **Direct Access**: Visit `/coach_payroll.html`

### Setting Date Ranges

1. **Quick Selection**: Choose from predefined ranges (Current Month, Last Month, etc.)
2. **Custom Range**: Select "Custom Range" and enter specific start/end dates
3. **Load Data**: Click "Load Data" to fetch payroll information

### Managing Coach Rates

1. **Inline Editing**: Click on rate input fields in the payroll table
2. **Modal Editing**: Click "Edit Rate" button for detailed rate adjustment
3. **Rate Validation**: Rates must be between 0-100%

### Exporting Data

1. Click "Export to CSV" button
2. File will download with format: `coach-payroll-YYYY-MM-DD.csv`
3. Contains weekly breakdown for all coaches

## Weekly Breakdown Logic

### Week Calculation
- **Week 1**: Days 1-7 of the month
- **Week 2**: Days 8-14 of the month
- **Week 3**: Days 15-21 of the month
- **Week 4**: Days 22-31 of the month

### Payroll Calculation
```
Coach Pay = Class Revenue × (Coach Rate / 100)
```

### Attendance Metrics
- **High Attendance**: ≥80% capacity (Green badge)
- **Medium Attendance**: 60-79% capacity (Orange badge)
- **Low Attendance**: <60% capacity (Red badge)

## File Structure

```
├── coach_payroll.html          # Main payroll dashboard
├── server.js                   # Backend API endpoints
├── admin.html                  # Admin navigation integration
├── test_payroll.js            # API testing script
└── PAYROLL_SYSTEM_README.md   # This documentation
```

## Testing

Run the test script to verify API functionality:

```bash
node test_payroll.js
```

## Integration Points

### Admin Dashboard
- Added "Coach Payroll" navigation item
- Integrated with existing admin interface
- Maintains consistent styling and UX

### Database Integration
- Uses existing `coach_camp_rates` table
- Leverages `user_package_dates` for attendance data
- Compatible with current package and coach structures

## Future Enhancements

### Planned Features
- **Time-based Rates**: Different rates for different times of day
- **Performance Bonuses**: Additional pay for high attendance
- **Payroll Reports**: Monthly/quarterly summary reports
- **Direct Deposit Integration**: Automated payment processing
- **Tax Calculations**: Built-in tax withholding calculations

### Technical Improvements
- **Real-time Updates**: WebSocket integration for live data
- **Advanced Filtering**: Filter by coach, program, or date range
- **Bulk Rate Updates**: Update multiple coach rates at once
- **Audit Trail**: Track rate changes and modifications

## Troubleshooting

### Common Issues

1. **No Data Displayed**
   - Check date range selection
   - Verify database has attendance data
   - Ensure coaches are assigned to classes

2. **Rate Updates Not Saving**
   - Verify coach ID exists in database
   - Check program name matches exactly
   - Ensure rate is between 0-100

3. **API Errors**
   - Check server is running
   - Verify database connection
   - Review server logs for detailed errors

### Debug Mode
Enable console logging for detailed debugging:
```javascript
// In browser console
localStorage.setItem('debug', 'true');
```

## Support

For technical support or feature requests, please refer to the main project documentation or contact the development team.
