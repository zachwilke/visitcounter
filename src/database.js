const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'visitors.db');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Initialize database with WAL mode for better concurrent performance
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    counter_name TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    visited_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (counter_name) REFERENCES counters(name)
  );

  CREATE INDEX IF NOT EXISTS idx_visits_counter ON visits(counter_name);
  CREATE INDEX IF NOT EXISTS idx_visits_time ON visits(visited_at);
`);

// Prepared statements for better performance
const getCounterStmt = db.prepare('SELECT * FROM counters WHERE name = ?');
const insertCounterStmt = db.prepare(`
  INSERT OR IGNORE INTO counters (name, count) VALUES (?, 0)
`);
const incrementCounterStmt = db.prepare(`
  UPDATE counters
  SET count = count + 1, updated_at = datetime('now')
  WHERE name = ?
`);
const recordVisitStmt = db.prepare(`
  INSERT INTO visits (counter_name, ip_address, user_agent) VALUES (?, ?, ?)
`);

/**
 * Increment the visitor counter and optionally record visit details
 * Uses a transaction for atomicity
 */
const incrementCounter = db.transaction((name, ipAddress = null, userAgent = null) => {
  insertCounterStmt.run(name);
  incrementCounterStmt.run(name);
  recordVisitStmt.run(name, ipAddress, userAgent);
  return getCounterStmt.get(name);
});

/**
 * Get current count without incrementing
 */
function getCounter(name) {
  insertCounterStmt.run(name);
  return getCounterStmt.get(name);
}

/**
 * Get visit statistics for a counter
 */
function getVisitStats(name, limit = 100) {
  const stmt = db.prepare(`
    SELECT visited_at, ip_address
    FROM visits
    WHERE counter_name = ?
    ORDER BY visited_at DESC
    LIMIT ?
  `);
  return stmt.all(name, limit);
}

/**
 * Get all counters
 */
function getAllCounters() {
  return db.prepare('SELECT * FROM counters ORDER BY count DESC').all();
}

/**
 * Close the database connection gracefully
 */
function close() {
  db.close();
}

module.exports = {
  incrementCounter,
  getCounter,
  getVisitStats,
  getAllCounters,
  close
};
