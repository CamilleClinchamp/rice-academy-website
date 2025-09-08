# Local Development Setup for C2 Tennis Academy

This setup allows you to test your entire application locally, including both frontend and backend changes, without deploying to production.

## 🚀 Quick Start

### Option 1: Full Local Development (Recommended)
Run both frontend and backend locally with your live database:

```bash
# Install dependencies
npm install

# Start both frontend and backend servers
npm run local:full

# Or with auto-reload (requires nodemon)
npm run local:full:watch
```

### Option 2: Local Backend Only
Run only the backend locally (frontend will be served by the backend):

```bash
# Start local backend server
npm run local:backend

# Or with auto-reload
npm run local:backend:watch
```

### Option 3: Proxy Mode (Original Setup)
Run frontend locally, proxy API calls to live backend:

```bash
# Set environment variable for proxy mode
export DEV_MODE=proxy

# Start local development server
npm run local:dev
```

## 📁 Files Created/Modified

- `local-dev-config.js` - Enhanced configuration for API endpoints and database
- `local-dev-server.js` - Updated local development server with mode support
- `local-backend-server.js` - New local backend server
- `LOCAL_DEVELOPMENT_README.md` - This updated file

## 🔧 Development Modes

### 1. Full Local Mode (`DEV_MODE=local`)
- **Frontend**: Served locally on port 3001
- **Backend**: Runs locally on port 3001 (same server)
- **Database**: Uses live database (or local if configured)
- **Benefits**: Test both frontend and backend changes locally

### 2. Proxy Mode (`DEV_MODE=proxy`)
- **Frontend**: Served locally on port 3001
- **Backend**: Proxied to live backend
- **Database**: Live database
- **Benefits**: Test frontend changes with live data

## 🗄️ Database Configuration

### Using Live Database (Default)
The default setup uses your live Render database. This is safe and allows you to test with real data.

### Using Local Database (Optional)
To use a local PostgreSQL database:

1. **Install PostgreSQL locally**
2. **Create a local database**:
   ```bash
   createdb c2tennis
   ```
3. **Set environment variables**:
   ```bash
   export USE_LOCAL_DB=true
   export DB_HOST=localhost
   export DB_PORT=5432
   export DB_NAME=c2tennis
   export DB_USER=your_username
   export DB_PASSWORD=your_password
   ```
4. **Run the application**:
   ```bash
   npm run local:full
   ```

## 📋 Available Scripts

```bash
# Full local development (frontend + backend)
npm run local:full

# Full local development with auto-reload
npm run local:full:watch

# Local backend only
npm run local:backend

# Local backend with auto-reload
npm run local:backend:watch

# Local frontend only (proxy mode)
npm run local:dev

# Local frontend with auto-reload (proxy mode)
npm run local:dev:watch

# Production server
npm run server

# Production server with auto-reload
npm run server:dev
```

## 🌐 URLs

### Full Local Mode
- **Frontend**: `http://localhost:3001`
- **Backend**: `http://localhost:3000`
- **Health Check**: `http://localhost:3001/health`
- **Dev Info**: `http://localhost:3001/dev-info`

### Proxy Mode
- **Frontend**: `http://localhost:3001`
- **Backend**: `https://rice-academy-website-1.onrender.com` (proxied)
- **Health Check**: `http://localhost:3001/health`

## 🧪 Testing Your Setup

### 1. Health Check
Visit `http://localhost:3001/health` to verify your setup.

### 2. Development Info
Visit `http://localhost:3001/dev-info` to see your current configuration.

### 3. Test Pages
- `http://localhost:3001/parent_portal.html`
- `http://localhost:3001/login.html`
- `http://localhost:3001/booking.html`
- `http://localhost:3001/admin.html`

## 🔍 Troubleshooting

### Backend Not Starting
```bash
# Check if port 3000 is available
lsof -i :3000

# Kill process if needed
kill -9 <PID>
```

### Frontend Not Starting
```bash
# Check if port 3001 is available
lsof -i :3001

# Kill process if needed
kill -9 <PID>
```

### Database Connection Issues
```bash
# Check database connection
npm run test:db

# Verify environment variables
echo $DATABASE_URL
echo $DB_HOST
echo $DB_PORT
```

### CORS Errors
- Full local mode: CORS is configured for localhost
- Proxy mode: Your backend already allows localhost in CORS

### Session Issues
- Make sure you're logged in on the live site first
- Sessions are shared between local and live (same domain cookies)

## 🎯 Development Workflow

### For Frontend Changes Only
```bash
# Use proxy mode
export DEV_MODE=proxy
npm run local:dev
```

### For Backend Changes Only
```bash
# Use local backend only
npm run local:backend
```

### For Both Frontend and Backend Changes
```bash
# Use full local mode (recommended)
npm run local:full
```

## 🔒 Security Notes

- This setup is for development only
- Using live database is safe for testing
- Use test accounts when possible
- Don't commit sensitive data

## 📝 Environment Variables

### Required for Full Local Mode
```bash
export DEV_MODE=local
export NODE_ENV=development
```

### Optional for Local Database
```bash
export USE_LOCAL_DB=true
export DB_HOST=localhost
export DB_PORT=5432
export DB_NAME=c2tennis
export DB_USER=your_username
export DB_PASSWORD=your_password
```

### For Proxy Mode
```bash
export DEV_MODE=proxy
export NODE_ENV=development
```

## 🆘 Common Issues

### "Module not found: concurrently"
```bash
npm install concurrently
```

### "Cannot connect to local backend"
- Make sure your local backend is running on port 3000
- Check if port 3000 is available
- Verify no other process is using the port

### "Database connection failed"
- Check your database credentials
- Verify PostgreSQL is running
- Check network connectivity

### "Session not working"
- Log in on the live site first
- Clear browser cookies and try again
- Check if cookies are being set properly

## 🎉 Benefits

✅ **Full Local Testing** - Test both frontend and backend changes  
✅ **Live Data** - Use real database data for testing  
✅ **No Deployment** - Skip the deploy cycle  
✅ **Isolated Environment** - Test changes safely  
✅ **Flexible Modes** - Choose the right setup for your needs  
✅ **Auto-reload** - See changes immediately  

## 📞 Support

If you encounter issues:
1. Check the browser console for errors
2. Check the terminal for server logs
3. Run the health check endpoint
4. Verify your backend is accessible
5. Check the dev-info endpoint for configuration

---

**Happy coding! 🚀** 