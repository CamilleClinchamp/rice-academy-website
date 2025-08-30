require('dotenv').config();
const config = require('./local-dev-config.js');

// Set environment variables for local development
process.env.NODE_ENV = 'development';
process.env.DEV_MODE = 'local';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'local-dev-secret-key-2024';

// Override database configuration if using local database
if (config.isUsingLocalDatabase()) {
  const dbConfig = config.getDatabaseConfig();
  process.env.DB_HOST = dbConfig.host;
  process.env.DB_PORT = dbConfig.port;
  process.env.DB_NAME = dbConfig.database;
  process.env.DB_USER = dbConfig.user;
  process.env.DB_PASSWORD = dbConfig.password;
  // Clear DATABASE_URL to use individual config
  delete process.env.DATABASE_URL;
  console.log('🔧 [LOCAL BACKEND] Using local database configuration');
} else {
  // Ensure DATABASE_URL is set for live database
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = 'postgresql://c2admin:qMMLyoTfsJDon1hR78Vy73YDI5UsyIJp@dpg-d2i2hifdiees73cq8mqg-a.oregon-postgres.render.com/c2_tennis_db_t0l9';
  }
  console.log('🔧 [LOCAL BACKEND] Using live database configuration');
  console.log('🔗 Database URL:', process.env.DATABASE_URL.replace(/:[^:@]*@/, ':****@')); // Hide password in logs
}

// Set port for local backend
process.env.PORT = config.LOCAL_BACKEND_PORT;

console.log('🚀 [LOCAL BACKEND] Starting local backend server...');
console.log(`📍 Backend URL: http://localhost:${config.LOCAL_BACKEND_PORT}`);
console.log(`🔧 Development Mode: ${config.DEV_MODE}`);
console.log(`🗄️ Database: ${config.isUsingLocalDatabase() ? 'Local' : 'Live'}`);
console.log(`🌐 Environment: ${process.env.NODE_ENV}`);

// Import and start the main server
try {
  // Clear module cache to ensure fresh import
  delete require.cache[require.resolve('./server.js')];
  
  // Import the main server
  const { app } = require('./server.js');
  
  // Start the server manually since require.main !== module
  const PORT = process.env.PORT || config.LOCAL_BACKEND_PORT;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ [LOCAL BACKEND] Server started successfully on http://0.0.0.0:${PORT}!`);
    console.log('💡 Press Ctrl+C to stop the server');
  });
  
} catch (error) {
  console.error('❌ [LOCAL BACKEND] Failed to start server:', error);
  process.exit(1);
}
