# Local Development with Live Database Setup

## Overview
This setup allows you to run your frontend and backend locally while connecting to your live database on Render. This is perfect for testing changes without affecting your live environment.

## Configuration

### Environment Variables (.env file)
Your `.env` file is configured with:
- **Live Database**: Render PostgreSQL database
- **Stripe Keys**: Live Stripe configuration
- **Local Development**: Frontend on port 3001, Backend on port 3001 (same server)

### Database Connection
- **Host**: `dpg-d2i2hifdiees73cq8mqg-a.oregon-postgres.render.com`
- **Database**: `c2_tennis_db_t0l9`
- **User**: `c2admin`
- **SSL**: Enabled (required for Render)

## Quick Start

### Option 1: Use the startup script (Recommended)
```bash
./start-local-dev-with-live-db.sh
```

### Option 2: Manual startup
```bash
# Start both frontend and backend
npm run local:full

# Or start them separately
npm run local:backend  # Backend only (port 3000)
npm run local:dev      # Frontend only (port 3001)
```

## Available URLs

- **Frontend**: http://localhost:3001
- **Backend API**: http://localhost:3001
- **Health Check**: http://localhost:3001/health
- **Dev Info**: http://localhost:3001/dev-info

## Testing

### Test Database Connection
```bash
node test-live-db-connection.js
```

### Test Backend Only
```bash
npm run local:backend
```

### Test Frontend Only (with live backend proxy)
```bash
npm run local:dev:proxy
```

## Development Modes

### Full Local Mode (Default)
- Frontend: Local (port 3001)
- Backend: Local (port 3001)
- Database: Live (Render)

### Proxy Mode
- Frontend: Local (port 3001)
- Backend: Live (Render)
- Database: Live (Render)

To use proxy mode:
```bash
npm run local:dev:proxy
```

## Troubleshooting

### Port Already in Use
If you get "EADDRINUSE" errors:
1. Check what's using the port: `lsof -i :3000` or `lsof -i :3001`
2. Stop the process or change the port in `.env`

### Database Connection Issues
1. Verify your `.env` file has the correct `DATABASE_URL`
2. Test connection: `node test-live-db-connection.js`
3. Check if the Render database is active

### Stripe Issues
- Add your `STRIPE_SECRET_KEY` to `.env` for full Stripe functionality
- Without it, Stripe features will be mocked/disabled

## File Structure

```
├── .env                           # Environment configuration
├── local-dev-config.js           # Development configuration
├── local-dev-server.js           # Frontend development server
├── local-backend-server.js       # Backend development server
├── test-live-db-connection.js    # Database connection test
├── start-local-dev-with-live-db.sh # Quick startup script
└── LOCAL_DEVELOPMENT_WITH_LIVE_DB.md # This file
```

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | Live database connection string | `postgresql://user:pass@host/db` |
| `STRIPE_PUBLISHABLE_KEY` | Stripe publishable key | `pk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook secret | `whsec_...` |
| `NODE_ENV` | Environment | `development` |
| `DEV_MODE` | Development mode | `local` |
| `PORT` | Backend port | `3000` |

## Notes

- ✅ **Safe for testing**: Changes are made to your local environment only
- ✅ **Live data**: You're working with real data from your live database
- ✅ **Full functionality**: All features work as they would in production
- ⚠️ **Be careful**: Since you're using live data, be mindful of any destructive operations
- ⚠️ **Stripe**: Add your secret key for full payment functionality

## Backup

Your original `.env` file has been backed up as `.env.backup` in case you need to revert.
