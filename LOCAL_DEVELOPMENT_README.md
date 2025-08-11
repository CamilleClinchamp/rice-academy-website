# Local Development Setup for C2 Tennis Academy

This setup allows you to test your local frontend changes against your live backend data without deploying.

## 🚀 Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Start Local Development Server
```bash
npm run local:dev
```

### 3. Open Your Browser
Navigate to: `http://localhost:3000`

### 4. Test Your Setup
Visit: `http://localhost:3000/local-dev-test.html` to run tests

## 📁 Files Created

- `local-dev-config.js` - Configuration for API endpoints
- `local-dev-server.js` - Local development server with proxy
- `local-dev-test.html` - Test page to verify setup
- `LOCAL_DEVELOPMENT_README.md` - This file

## 🔧 How It Works

1. **Local Server**: Serves your HTML files locally on port 3000
2. **API Proxy**: All `/api/*` requests are automatically proxied to your live backend
3. **Live Data**: You get real data from your Render backend while testing locally
4. **No Deployment**: Test changes instantly without pushing to production

## 📋 Available Scripts

```bash
# Start local development server
npm run local:dev

# Start with auto-reload (requires nodemon)
npm run local:dev:watch

# Start production server
npm run server

# Start production server with auto-reload
npm run server:dev
```

## 🌐 URLs

- **Local Frontend**: `http://localhost:3000`
- **Live Backend**: `https://rice-academy-website-1.onrender.com`
- **Test Page**: `http://localhost:3000/local-dev-test.html`

## 🧪 Testing Your Setup

1. Open `http://localhost:3000/local-dev-test.html`
2. Click "Run All Tests" to verify everything works
3. Test individual pages like:
   - `http://localhost:3000/parent_portal.html`
   - `http://localhost:3000/login.html`
   - `http://localhost:3000/booking.html`

## 🔍 Troubleshooting

### CORS Errors
Your backend already allows `http://localhost:3000` in the CORS configuration.

### Session Issues
- Make sure you're logged in on the live site first
- Sessions are shared between local and live (same domain cookies)

### API Errors
- Check the console for proxy errors
- Verify your backend is running on Render
- Check network tab for failed requests

### Port Already in Use
If port 3000 is busy, edit `local-dev-config.js` and change `LOCAL_PORT` to another port (e.g., 3001).

## 🎯 Development Workflow

1. **Start local server**: `npm run local:dev`
2. **Make changes** to your HTML/CSS/JS files
3. **Test immediately** in browser at `http://localhost:3000`
4. **API calls work** - they're proxied to live backend
5. **When satisfied**, commit and push to deploy

## 🔒 Security Notes

- This setup is for development only
- API requests go through your live backend
- Use test accounts when possible
- Don't commit sensitive data

## 📝 Environment Variables

The local development server uses these environment variables:
- `NODE_ENV` - Set to 'development' for local testing
- `PORT` - Override default port (3000)

## 🆘 Common Issues

### "Module not found: http-proxy-middleware"
```bash
npm install http-proxy-middleware
```

### "Cannot connect to backend"
- Check if your Render backend is running
- Verify the URL in `local-dev-config.js`
- Check network connectivity

### "Session not working"
- Log in on the live site first
- Clear browser cookies and try again
- Check if cookies are being set properly

## 🎉 Benefits

✅ **Instant Testing** - See changes immediately  
✅ **Live Data** - Test with real backend data  
✅ **No Deployment** - Skip the deploy cycle  
✅ **Isolated Frontend** - Only frontend changes affect local  
✅ **Shared Sessions** - Login once, test everywhere  

## 📞 Support

If you encounter issues:
1. Check the browser console for errors
2. Check the terminal for server logs
3. Run the test page to diagnose issues
4. Verify your backend is accessible

---

**Happy coding! 🚀** 