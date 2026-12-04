-- Unhandled server errors (method, path without query string, message), kept
-- 7 days so the 15-minute ops alert can email the founder when they spike.
CREATE TABLE IF NOT EXISTS server_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_server_errors_created_at ON server_errors(created_at);
