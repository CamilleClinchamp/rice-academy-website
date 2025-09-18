#!/bin/bash

echo "🔄 Restarting server to apply database schema changes..."

# Find and kill any existing node processes running the server
echo "🛑 Stopping existing server processes..."
pkill -f "node.*server.js" || echo "No existing server processes found"

# Wait a moment for processes to stop
sleep 2

# Start the server
echo "🚀 Starting server..."
node server.js &

# Wait a moment for server to start
sleep 3

# Test the API endpoint
echo "🧪 Testing API endpoint..."
curl -s http://localhost:3000/api/offer-classes

echo ""
echo "✅ Server restart complete!"
echo "You can now test the programs management page."
