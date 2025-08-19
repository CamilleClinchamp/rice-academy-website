// Local Development Configuration
// This file helps manage API endpoints for local development vs production

const config = {
  // Your live backend URL on Render
  PRODUCTION_API_URL: 'https://rice-academy-website-1.onrender.com',
  
  // Local development settings
  LOCAL_PORT: 3001, // Changed from 3000 to avoid conflicts
  
  // Environment detection
  isDevelopment: process.env.NODE_ENV === 'development' || !process.env.NODE_ENV,
  isProduction: process.env.NODE_ENV === 'production',
  
  // Get the appropriate API URL based on environment
  getApiUrl: function() {
    if (this.isDevelopment) {
      return this.PRODUCTION_API_URL; // Use live backend for local frontend testing
    }
    return this.PRODUCTION_API_URL; // Production also uses the same backend
  },
  
  // Get the frontend URL for local development
  getFrontendUrl: function() {
    if (this.isDevelopment) {
      return `http://localhost:${this.LOCAL_PORT}`;
    }
    return this.PRODUCTION_API_URL; // Production frontend is served by the same server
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