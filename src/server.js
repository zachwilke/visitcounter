const express = require('express');
const path = require('path');
const db = require('./database');
const logger = require('./logger');

const app = express();
const PORT = process.env.PORT || 3000;
const COUNTER_NAME = process.env.COUNTER_NAME || 'default';

// Trust proxy for accurate IP addresses behind reverse proxies
app.set('trust proxy', true);

// Serve static files
app.use(express.static(path.join(__dirname, '..', 'public')));

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info(`${req.method} ${req.path}`, {
      status: res.statusCode,
      duration: `${duration}ms`,
      ip: req.ip
    });
  });
  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Get current count without incrementing
app.get('/api/count', (req, res) => {
  try {
    const counter = db.getCounter(COUNTER_NAME);
    res.json({
      count: counter.count,
      updatedAt: counter.updated_at
    });
  } catch (error) {
    logger.error('Failed to get counter', { error: error.message });
    res.status(500).json({ error: 'Failed to get counter' });
  }
});

// Increment counter and return new value
app.post('/api/count', (req, res) => {
  try {
    const ip = req.ip || req.connection.remoteAddress;
    const userAgent = req.get('User-Agent') || null;

    const counter = db.incrementCounter(COUNTER_NAME, ip, userAgent);

    logger.debug('Counter incremented', { count: counter.count, ip });

    res.json({
      count: counter.count,
      updatedAt: counter.updated_at
    });
  } catch (error) {
    logger.error('Failed to increment counter', { error: error.message });
    res.status(500).json({ error: 'Failed to increment counter' });
  }
});

// Get visitor count and increment (for simple page tracking)
app.get('/api/visit', (req, res) => {
  try {
    const ip = req.ip || req.connection.remoteAddress;
    const userAgent = req.get('User-Agent') || null;

    const counter = db.incrementCounter(COUNTER_NAME, ip, userAgent);

    logger.debug('Visit recorded', { count: counter.count, ip });

    res.json({
      count: counter.count,
      message: `You are visitor #${counter.count}!`
    });
  } catch (error) {
    logger.error('Failed to record visit', { error: error.message });
    res.status(500).json({ error: 'Failed to record visit' });
  }
});

// Get visit statistics
app.get('/api/stats', (req, res) => {
  try {
    const counter = db.getCounter(COUNTER_NAME);
    const recentVisits = db.getVisitStats(COUNTER_NAME, 10);

    res.json({
      totalVisits: counter.count,
      createdAt: counter.created_at,
      lastVisit: counter.updated_at,
      recentVisits: recentVisits.map(v => ({
        time: v.visited_at,
        ip: v.ip_address ? v.ip_address.substring(0, 10) + '...' : 'unknown'
      }))
    });
  } catch (error) {
    logger.error('Failed to get stats', { error: error.message });
    res.status(500).json({ error: 'Failed to get statistics' });
  }
});

// Counter badge image (SVG)
app.get('/api/badge', (req, res) => {
  try {
    const counter = db.getCounter(COUNTER_NAME);
    const count = counter.count.toLocaleString();

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="120" height="28">
        <rect width="120" height="28" rx="4" fill="#555"/>
        <rect x="50" width="70" height="28" rx="4" fill="#4c1"/>
        <rect x="50" width="4" height="28" fill="#4c1"/>
        <text x="25" y="18" fill="#fff" font-family="Verdana" font-size="11" text-anchor="middle">visitors</text>
        <text x="85" y="18" fill="#fff" font-family="Verdana" font-size="11" text-anchor="middle">${count}</text>
      </svg>
    `.trim();

    res.type('image/svg+xml');
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(svg);
  } catch (error) {
    logger.error('Failed to generate badge', { error: error.message });
    res.status(500).send('Error generating badge');
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error('Unhandled error', { error: err.message, stack: err.stack });
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
const server = app.listen(PORT, () => {
  logger.info(`Visitor counter running on port ${PORT}`);
  logger.info(`Counter name: ${COUNTER_NAME}`);
});

// Graceful shutdown
function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully...`);

  server.close(() => {
    logger.info('HTTP server closed');

    try {
      db.close();
      logger.info('Database connection closed');
    } catch (err) {
      logger.error('Error closing database', { error: err.message });
    }

    process.exit(0);
  });

  // Force exit after 10 seconds
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Handle uncaught errors
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', { error: err.message, stack: err.stack });
  shutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection', { reason: String(reason) });
});

module.exports = app;
