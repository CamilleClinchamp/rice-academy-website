const express = require('express');
const path = require('path');
const { createProxyMiddleware } = require('http-proxy-middleware');
const config = require('./local-dev-config.js');

const app = express();
const PORT = config.LOCAL_PORT;

console.log('🚀 [LOCAL DEV SERVER] Starting local development server...');
console.log(`📍 Frontend URL: http://localhost:${PORT}`);
console.log(`🔧 Development Mode: ${config.DEV_MODE}`);
console.log(`🔗 Backend URL: ${config.getApiUrl()}`);

// Add error handling middleware at the top
app.use((err, req, res, next) => {
  console.error('🔍 [LOCAL SERVER ERROR] Unhandled error:', {
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method
  });
  
  res.status(500).json({
    error: 'Internal server error',
    message: 'Something went wrong'
  });
});

// Serve static files (HTML, CSS, JS, images)
app.use(express.static(__dirname));

// API routing based on development mode
if (config.isFullLocalMode()) {
  // Local mode: Proxy to local backend
  console.log('🔧 [LOCAL DEV SERVER] Running in LOCAL mode - proxying to local backend');
  
  app.use('/api', createProxyMiddleware({
    target: config.getApiUrl(),
    changeOrigin: true,
    secure: false, // Local backend doesn't use HTTPS
    cookieDomainRewrite: false, // Preserve cookie domain
    onProxyReq: (proxyReq, req, res) => {
      console.log(`🔄 [LOCAL PROXY] ${req.method} ${req.url} → ${config.getApiUrl()}${req.url}`);
      console.log(`🍪 [LOCAL PROXY] Cookies: ${req.headers.cookie || 'None'}`);
    },
    onProxyRes: (proxyRes, req, res) => {
      console.log(`✅ [LOCAL PROXY] ${req.method} ${req.url} → ${proxyRes.statusCode}`);
    },
    onError: (err, req, res) => {
      console.error(`❌ [LOCAL PROXY ERROR] ${req.method} ${req.url}:`, err.message);
      console.error('💡 Make sure your local backend is running on port', config.LOCAL_BACKEND_PORT);
      res.status(500).json({ 
        error: 'Local backend not available', 
        message: `Please start your local backend server on port ${config.LOCAL_BACKEND_PORT}`,
        suggestion: 'Run: npm run local:backend'
      });
    }
  }));
} else {
  // Proxy mode: Proxy to live backend
  console.log('🔧 [LOCAL DEV SERVER] Running in PROXY mode - proxying to live backend');
  
  app.use('/api', createProxyMiddleware({
    target: config.getApiUrl(),
    changeOrigin: true,
    secure: true,
    onProxyReq: (proxyReq, req, res) => {
      console.log(`🔄 [PROXY] ${req.method} ${req.url} → ${config.getApiUrl()}${req.url}`);
    },
    onProxyRes: (proxyRes, req, res) => {
      console.log(`✅ [PROXY] ${req.method} ${req.url} → ${proxyRes.statusCode}`);
    },
    onError: (err, req, res) => {
      console.error(`❌ [PROXY ERROR] ${req.method} ${req.url}:`, err.message);
      res.status(500).json({ error: 'Proxy error', message: err.message });
    }
  }));
}

// Serve HTML files with proper MIME type
app.get('*.html', (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.sendFile(path.join(__dirname, req.path));
});

// Default route - serve index.html
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Health check endpoint
app.get('/health', (req, res) => {
  try {
    console.log('🔍 [HEALTH] Health check requested');
    res.json({ 
      status: 'ok', 
      environment: 'local-development',
      mode: config.DEV_MODE,
      backend: config.getApiUrl(),
      database: config.isUsingLocalDatabase() ? 'Local' : 'Live',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('🔍 [HEALTH ERROR] Error in health endpoint:', err);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Something went wrong'
    });
  }
});

// Development info endpoint
app.get('/dev-info', (req, res) => {
  res.json({
    mode: config.DEV_MODE,
    backend: config.getApiUrl(),
    database: config.isUsingLocalDatabase() ? 'Local' : 'Live',
    frontend: config.getFrontendUrl(),
    environment: process.env.NODE_ENV,
    timestamp: new Date().toISOString()
  });
});

// Add a catch-all error handler at the end
app.use((err, req, res, next) => {
  console.error('🔍 [FINAL ERROR HANDLER] Unhandled error:', {
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method
  });
  
  res.status(500).json({
    error: 'Internal server error',
    message: 'Something went wrong'
  });
});

app.listen(PORT, () => {
  console.log('✅ [LOCAL DEV SERVER] Local Development Server Started!');
  console.log(`📍 Frontend: http://localhost:${PORT}`);
  console.log(`🔗 Backend: ${config.getApiUrl()}`);
  console.log(`🗄️ Database: ${config.isUsingLocalDatabase() ? 'Local' : 'Live'}`);
  console.log(`📁 Serving files from: ${__dirname}`);
  
  if (config.isFullLocalMode()) {
    console.log('💡 API requests will be proxied to your LOCAL backend');
    console.log('💡 Make sure to start your local backend with: npm run local:backend');
  } else {
    console.log('💡 API requests will be proxied to your LIVE backend');
  }
  
  console.log('🔧 Press Ctrl+C to stop the server');
}); 