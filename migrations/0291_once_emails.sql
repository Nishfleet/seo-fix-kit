-- One row per order, payment or admin email, keyed so it is sent at most once.
-- status: sending, retry, sent, failed (the provider refused it) or unknown (no clear answer, never resent).
CREATE TABLE IF NOT EXISTS once_emails (
  key TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL DEFAULT '',
  recipient TEXT NOT NULL,
  message_json TEXT NOT NULL DEFAULT '',
  log_json TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  next_attempt_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_once_emails_status ON once_emails (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_once_emails_owner ON once_emails (owner_email);
