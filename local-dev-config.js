// Local Development Configuration
// This file helps manage API endpoints for local development vs production

const config = {
  // Your live backend URL on Render
  PRODUCTION_API_URL: 'https://rice-academy-website-1.onrender.com',
  
  // Local development settings
  LOCAL_PORT: 3001, // Frontend port
  LOCAL_BACKEND_PORT: 3000, // Backend port
  
  // Environment detection
  isDevelopment: process.env.NODE_ENV === 'development' || !process.env.NODE_ENV,
  isProduction: process.env.NODE_ENV === 'production',
  
  // Development mode: 'local' or 'proxy'
  // 'local' = Run both frontend and backend locally
  // 'proxy' = Run frontend locally, proxy API calls to live backend
  DEV_MODE: process.env.DEV_MODE || 'local', // Default to local mode
  
  // Database configuration for local development
  DATABASE: {
    // Use local database or live database
    // Set to false to use live database with local backend
    USE_LOCAL_DB: process.env.USE_LOCAL_DB === 'true' || false,
    
    // Local database configuration (if USE_LOCAL_DB is true)
    LOCAL: {
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 5432,
      database: process.env.DB_NAME || 'c2tennis',
      user: process.env.DB_USER || 'ricardocarvajalino',
      password: process.env.DB_PASSWORD || '',
      ssl: false
    },
    
    // Live database configuration (if USE_LOCAL_DB is false)
    LIVE: {
      connectionString: process.env.DATABASE_URL || 'postgresql://c2admin:qMMLyoTfsJDon1hR78Vy73YDI5UsyIJp@dpg-d2i2hifdiees73cq8mqg-a.oregon-postgres.render.com/c2_tennis_db_t0l9',
      ssl: { rejectUnauthorized: false }
    }
  },
  
  // Get the appropriate API URL based on environment and mode
  getApiUrl: function() {
    if (this.isDevelopment && this.DEV_MODE === 'local') {
      return `http://localhost:${this.LOCAL_BACKEND_PORT}`;
    }
    return this.PRODUCTION_API_URL;
  },
  
  // Get the frontend URL for local development
  getFrontendUrl: function() {
    if (this.isDevelopment) {
      return `http://localhost:${this.LOCAL_PORT}`;
    }
    return this.PRODUCTION_API_URL;
  },
  
  // Get database configuration
  getDatabaseConfig: function() {
    if (this.isDevelopment && this.DEV_MODE === 'local' && this.DATABASE.USE_LOCAL_DB) {
      return this.DATABASE.LOCAL;
    }
    return this.DATABASE.LIVE;
  },
  
  // Check if we're running in full local mode
  isFullLocalMode: function() {
    return this.isDevelopment && this.DEV_MODE === 'local';
  },
  
  // Check if we're using local database
  isUsingLocalDatabase: function() {
    return this.isDevelopment && this.DEV_MODE === 'local' && this.DATABASE.USE_LOCAL_DB;
  }
};

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
  module.exports = config;
}

// Make available globally for browser use
if (typeof window !== 'undefined') {
  window.config = config;
} 