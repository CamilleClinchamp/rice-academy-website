#!/bin/bash

# Local Development Startup Script for C2 Tennis Academy
# This script helps you start your local development environment

echo "🚀 C2 Tennis Academy - Local Development Setup"
echo "=============================================="

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    echo "❌ Node.js is not installed. Please install Node.js first."
    exit 1
fi

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    echo "❌ npm is not installed. Please install npm first."
    exit 1
fi

# Check if dependencies are installed
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    npm install
fi

# Set default environment variables
export NODE_ENV=development
export DEV_MODE=local

echo ""
echo "🔧 Configuration:"
echo "   Environment: $NODE_ENV"
echo "   Mode: $DEV_MODE"
echo "   Frontend Port: 3001"
echo "   Backend Port: 3000"
echo ""

# Ask user for development mode
echo "Choose your development mode:"
echo "1) Full Local (Frontend + Backend + Live Database) - RECOMMENDED"
echo "2) Full Local with Local Database"
echo "3) Proxy Mode (Frontend + Live Backend)"
echo "4) Backend Only"
echo ""

read -p "Enter your choice (1-4): " choice

case $choice in
    1)
        echo "🚀 Starting Full Local Development (Live Database)..."
        npm run local:full
        ;;
    2)
        echo "🚀 Starting Full Local Development (Local Database)..."
        export USE_LOCAL_DB=true
        npm run local:full
        ;;
    3)
        echo "🚀 Starting Proxy Mode..."
        export DEV_MODE=proxy
        npm run local:dev
        ;;
    4)
        echo "🚀 Starting Backend Only..."
        npm run local:backend
        ;;
    *)
        echo "❌ Invalid choice. Exiting."
        exit 1
        ;;
esac
