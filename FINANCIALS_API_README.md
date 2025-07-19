# Financials API Implementation

This document describes the backend implementation for the C2 Tennis Academy Finance Dashboard.

## Overview

The financials API provides aggregated financial data from the PostgreSQL database to populate the finance dashboard with revenue, expenses, coach payouts, and profit calculations.

## API Endpoint

### GET /api/financials

**Parameters:**
- `start` (required): Start date in YYYY-MM-DD format
- `end` (required): End date in YYYY-MM-DD format

**Example:**
```
GET /api/financials?start=2024-01-01&end=2024-01-31
```

**Response:**
```json
{
  "display_total_revenue": 15000.00,
  "display_total_expenses": 2000.00,
  "display_net_profit": 8000.00,
  "display_total_coach_payroll": 5000.00,
  "display_profit_margin": "53.33%",
  "display_gross_profit": 10000.00,
  "display_total_overhead_card": 2000.00,
  "coachPayrollBody": [
    {
      "coach": "John Smith",
      "program": "Summer Camp",
      "lessons": 10,
      "payout": 2500.00
    }
  ]
}
```

## Database Tables Used

1. **packages**: Contains program, total_lessons, date_of_purchase, student_id, and package price info
2. **user_package_dates**: Tracks which dates a package was used and which coach taught it
3. **daily_coach_assignments**: Maps program + date to coach_name (confirms who was assigned that day)
4. **coach_camp_rates**: Defines each coach's payout (either percent or fixed) per program
5. **coaches**: Coach names and IDs
6. **overhead_expenses**: Includes director_salary and admin_expenses by month
7. **expenses**: Custom expense entries with amount and date

## Calculations

- **Total Revenue**: Sum of package prices from packages table
- **Coach Payouts**: Calculated based on coach_camp_rates (fixed or percentage)
- **Academy Share**: Revenue - Coach Payouts
- **Total Overhead**: Sum of director_salary + admin_expenses
- **Gross Profit**: Revenue - Coach Payouts
- **Net Profit**: Gross Profit - Overhead - Expenses
- **Profit Margin**: (Net Profit / Total Revenue) * 100

## Frontend Integration

The `finances_standalone.html` file includes JavaScript that:
1. Fetches data from the API when the "Load Data for Selected Period" button is clicked
2. Populates summary cards with financial metrics
3. Updates the coach payroll table with individual coach data
4. Sets default date range to current month

## Setup Instructions

1. Ensure PostgreSQL database is running with the required tables
2. Set up environment variables in `.env` file:
   ```
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=c2_tennis_db
   DB_USER=your_username
   DB_PASSWORD=your_password
   ```
3. Install dependencies: `npm install`
4. Start the server: `npm start` or `node server.js`
5. Access the finance dashboard through the admin portal or directly at `finances_standalone.html`

## Notes

- The API requires both start and end dates to be provided
- All monetary values are returned as numbers (not strings)
- Coach payouts are calculated based on the rate_type (fixed or percent) in coach_camp_rates
- The API handles cases where no data is found by returning zeros
- Error handling includes proper HTTP status codes and error messages 