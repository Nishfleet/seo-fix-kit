-- One row per 15-minute status check, kept 90 days for the public status history.
CREATE TABLE IF NOT EXISTS status_checks (
  checked_at TEXT PRIMARY KEY,
  ok INTEGER NOT NULL,
  down TEXT NOT NULL DEFAULT ''
);
