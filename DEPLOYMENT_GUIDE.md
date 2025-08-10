# Deployment Guide - Session Fixes to Production

## 🚀 **Deploy Session Fixes to Render**

### **Current Issue:**
- Production server at `https://www.c2tennisacademy.com` has session issues
- Users get 401 Unauthorized errors after login
- Session store not properly configured in production

### **Fixes Applied Locally:**
- ✅ Fixed database configuration (c2tennis database)
- ✅ Enhanced session store management
- ✅ Improved session debugging
- ✅ Fixed package.json start script

### **Deployment Steps:**

#### **1. Commit and Push Changes**
```bash
git add .
git commit -m "Fix session management issues for production deployment"
git push origin main
```

#### **2. Render Dashboard Configuration**

**Environment Variables to Set in Render:**
```
NODE_ENV=production
PORT=10000
DB_HOST=your-production-db-host
DB_PORT=5432
DB_NAME=c2tennis
DB_USER=your-production-db-user
DB_PASSWORD=your-production-db-password
SESSION_SECRET=your-secure-session-secret
FORCE_HTTPS=true
COOKIE_DOMAIN=.c2tennisacademy.com
STRIPE_SECRET_KEY=your-stripe-secret-key
STRIPE_PUBLISHABLE_KEY=your-stripe-publishable-key
STRIPE_WEBHOOK_SECRET=your-stripe-webhook-secret
GMAIL_USER=your-gmail-user
GMAIL_APP_PASSWORD=your-gmail-app-password
YOUR_DOMAIN=https://www.c2tennisacademy.com
```

#### **3. Database Setup**
Ensure your production database has:
- Database name: `c2tennis`
- User with proper permissions
- `user_sessions` table (will be created automatically)

#### **4. Deploy to Render**
1. Go to your Render dashboard
2. Select your web service
3. Go to "Environment" tab
4. Set all the environment variables above
5. Go to "Manual Deploy" tab
6. Click "Deploy latest commit"

#### **5. Verify Deployment**
After deployment, test these endpoints:
- `https://www.c2tennisacademy.com/api/session/health`
- `https://www.c2tennisacademy.com/api/session/debug`
- `https://www.c2tennisacademy.com/debug.html`

### **Expected Results After Deployment:**

#### **Session Health Check:**
```json
{
  "sessionStore": {
    "ready": true,
    "client": true,
    "connected": true
  },
  "database": {
    "poolConnected": true
  }
}
```

#### **Login Process:**
1. User logs in successfully
2. Session is saved to database
3. Session persists across requests
4. No more 401 Unauthorized errors

### **Troubleshooting:**

#### **If deployment fails:**
1. Check Render logs for errors
2. Verify environment variables are set correctly
3. Ensure database connection is working
4. Check if the database exists and is accessible

#### **If sessions still don't work:**
1. Visit `/debug.html` to check session health
2. Check server logs for session store errors
3. Verify database permissions
4. Test database connection manually

#### **Common Issues:**
- **Database connection failed**: Check DB_HOST, DB_USER, DB_PASSWORD
- **Session store not ready**: Check database permissions and connectivity
- **Cookies not set**: Check COOKIE_DOMAIN and FORCE_HTTPS settings

### **Monitoring:**
- Use `/debug.html` for real-time session monitoring
- Check Render logs for any errors
- Monitor database connection health
- Test login functionality regularly

### **Rollback Plan:**
If issues occur after deployment:
1. Revert to previous commit
2. Deploy the reverted version
3. Investigate issues in staging environment first

## ✅ **Success Criteria:**
- [ ] Session health endpoint returns healthy status
- [ ] Users can log in without 401 errors
- [ ] Sessions persist across page refreshes
- [ ] Debug dashboard shows all systems operational
- [ ] No session store connection errors in logs 