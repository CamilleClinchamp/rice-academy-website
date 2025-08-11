const express = require('express');
const path = require('path');
const { createProxyMiddleware } = require('http-proxy-middleware');
const config = require('./local-dev-config.js');

const app = express();
const PORT = config.LOCAL_PORT;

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

// Proxy all API requests to your live backend
app.use('/api', createProxyMiddleware({
  target: config.PRODUCTION_API_URL,
  changeOrigin: true,
  secure: true,
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🔄 [PROXY] ${req.method} ${req.url} → ${config.PRODUCTION_API_URL}${req.url}`);
  },
  onProxyRes: (proxyRes, req, res) => {
    console.log(`✅ [PROXY] ${req.method} ${req.url} → ${proxyRes.statusCode}`);
  },
  onError: (err, req, res) => {
    console.error(`❌ [PROXY ERROR] ${req.method} ${req.url}:`, err.message);
    res.status(500).json({ error: 'Proxy error', message: err.message });
  }
}));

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
      backend: config.PRODUCTION_API_URL,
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
  console.log('🚀 Local Development Server Started!');
  console.log(`📍 Frontend: http://localhost:${PORT}`);
  console.log(`🔗 Backend: ${config.PRODUCTION_API_URL}`);
  console.log(`📁 Serving files from: ${__dirname}`);
  console.log('💡 API requests will be proxied to your live backend');
  console.log('🔧 Press Ctrl+C to stop the server');
}); 