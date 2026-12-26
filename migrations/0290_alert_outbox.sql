-- Alerts whose send failed for a passing reason, kept until a scheduled run sends them or they go stale.
-- A row is deleted once sent, refused for good or expired.
CREATE TABLE IF NOT EXISTS alert_outbox (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL DEFAULT 'email',
  topic TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL,
  recipient TEXT NOT NULL DEFAULT '',
  wants_json TEXT NOT NULL DEFAULT '[]',
  message_json TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  next_attempt_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alert_outbox_due ON alert_outbox (next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_alert_outbox_owner ON alert_outbox (owner_email);
