#!/bin/bash

echo "🚀 Starting Rice Academy Local Development with Live Database"
echo "=========================================================="

# Check if .env file exists
if [ ! -f .env ]; then
    echo "❌ Error: .env file not found!"
    echo "💡 Please make sure your .env file is configured with the live database URL"
    exit 1
fi

# Check if DATABASE_URL is set
if ! grep -q "DATABASE_URL" .env; then
    echo "❌ Error: DATABASE_URL not found in .env file!"
    echo "💡 Please make sure your .env file contains the live database URL"
    exit 1
fi

echo "✅ Environment configuration found"
echo "🔗 Using live database for local development"
echo ""

# Check if ports are available
echo "🔍 Checking port availability..."

# Check port 3001 (backend)
if lsof -Pi :3001 -sTCP:LISTEN -t >/dev/null ; then
    echo "⚠️  Warning: Port 3001 is already in use"
    echo "💡 You may need to stop other services using port 3001"
    echo "   Or change the backend port in your .env file"
fi

# Check port 3001 (frontend)
if lsof -Pi :3001 -sTCP:LISTEN -t >/dev/null ; then
    echo "⚠️  Warning: Port 3001 is already in use"
    echo "💡 You may need to stop other services using port 3001"
fi

echo ""

# Test database connection
echo "🧪 Testing database connection..."
if node test-live-db-connection.js; then
    echo "✅ Database connection successful!"
else
    echo "❌ Database connection failed!"
    echo "💡 Please check your DATABASE_URL in the .env file"
    exit 1
fi

echo ""
echo "🎯 Starting local development environment..."
echo ""

# Start the full local development environment
echo "📋 Available commands:"
echo "   npm run local:full        - Start both frontend and backend"
echo "   npm run local:backend     - Start only the backend"
echo "   npm run local:dev         - Start only the frontend"
echo ""

echo "🚀 Starting full local development environment..."
echo "📍 Frontend will be available at: http://localhost:3001"
echo "🔗 Backend will be available at: http://localhost:3001"
echo "🗄️ Database: Live (Render PostgreSQL)"
echo ""

# Start the full environment
npm run local:full
