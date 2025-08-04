# Rice Academy Server Setup

## Prerequisites

1. **Node.js** (version 14 or higher)
2. **PostgreSQL** database server
3. **npm** or **yarn** package manager

## Installation

1. Install dependencies:
```bash
npm install
```

## Database Setup

1. Create a PostgreSQL database named `rice_academy`
2. Set up environment variables (create a `.env` file in the root directory):

```env
# Database Configuration
DB_HOST=localhost
DB_PORT=5432
DB_NAME=rice_academy
DB_USER=postgres
DB_PASSWORD=your_password

# Session Secret (for development)
SESSION_SECRET=your-secret-key

# Stripe Configuration (optional for basic functionality)
STRIPE_ENV=test
STRIPE_TEST_PUBLISHABLE_KEY=your_test_publishable_key
STRIPE_TEST_SECRET_KEY=your_test_secret_key

# Email Configuration (optional)
GMAIL_USER=your_email@gmail.com
GMAIL_APP_PASSWORD=your_app_password
```

## Running the Server

### Development Mode
```bash
npm run server:dev
```

### Production Mode
```bash
npm run server
```

The server will start on `http://localhost:3000`

## Database Schema

The server will automatically create the required database tables on startup:

- `users` - User accounts
- `students` - Student information
- `packages` - Package/payment information
- `user_package_dates` - Scheduled lessons
- `daily_coach_assignments` - Coach assignments
- `blogs` - Blog posts
- `expenses` - Financial records
- `bookings` - Booking information

## Testing the API

1. Test database connection:
```bash
curl http://localhost:3000/api/test-db
```

2. Test the student schedule endpoint (requires authentication):
```bash
curl -X POST http://localhost:3000/api/student-schedule \
  -H "Content-Type: application/json" \
  -d '{"student_id": 1, "selected_days": ["2024-01-15", "2024-01-16"]}'
```

## Troubleshooting

### Database Connection Issues
- Ensure PostgreSQL is running
- Check that the database exists
- Verify environment variables are set correctly
- Check firewall settings if connecting to remote database

### 500 Errors
- Check server logs for detailed error messages
- Verify database schema is created correctly
- Ensure all required environment variables are set

### Session Issues
- Make sure `SESSION_SECRET` is set
- Check that the `user_sessions` table exists in the database

## Development Notes

- The server uses Express.js with PostgreSQL
- Session storage is handled by `connect-pg-simple`
- File uploads are stored in the `uploads/` directory
- Static files are served from the root directory 