# Render Database Setup Guide

## 🚨 **URGENT: Production Database Missing**

The error shows that the `c2tennis` database doesn't exist on your Render PostgreSQL service.

## 🔧 **Step-by-Step Fix:**

### **Option 1: Render Dashboard (Recommended)**

1. **Go to Render Dashboard**
   - Visit: https://dashboard.render.com/
   - Sign in to your account

2. **Find Your PostgreSQL Service**
   - Look for your PostgreSQL database service
   - Click on it to open the details

3. **Access PostgreSQL Console**
   - In the service details, find "Connect" or "Console" section
   - Click "Connect" or "Open Console"

4. **Create the Database**
   ```sql
   CREATE DATABASE c2tennis;
   ```

5. **Verify Creation**
   ```sql
   \l
   ```
   You should see `c2tennis` in the list.

### **Option 2: Using psql Command Line**

If you have the connection details:

```bash
# Connect to your Render PostgreSQL
psql "postgresql://username:password@host:port/postgres"

# Create the database
CREATE DATABASE c2tennis;

# Verify
\l
```

### **Option 3: Using Render CLI**

```bash
# Install Render CLI if not installed
npm install -g @render/cli

# Login to Render
render login

# Connect to your database service
render db connect your-database-service-name

# Create database
CREATE DATABASE c2tennis;
```

## 🔍 **Verify Environment Variables**

Make sure your Render web service has these environment variables set:

```
DB_HOST=your-postgres-host.render.com
DB_PORT=5432
DB_NAME=c2tennis
DB_USER=your-postgres-user
DB_PASSWORD=your-postgres-password
```

## 🚀 **After Database Creation**

1. **Redeploy your web service** on Render
2. **The server will automatically create all tables** when it starts
3. **Session management will work properly**

## 📞 **Need Help?**

If you can't access the Render dashboard or need assistance:
1. Check your Render account access
2. Contact Render support if needed
3. The database creation is a one-time setup

## ✅ **Expected Result**

After creating the database, your server should start with:
```
✅ Database connection successful
✅ Session store initialization successful
✅ Session store is ready for use
``` 