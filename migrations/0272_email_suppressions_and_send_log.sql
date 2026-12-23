CREATE TABLE IF NOT EXISTS email_suppressions (
  recipient_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  tag TEXT NOT NULL DEFAULT '',
  bulk INTEGER NOT NULL DEFAULT 0,
  recipient_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_sends_day ON email_sends (day, bulk, status);

CREATE INDEX IF NOT EXISTS idx_email_sends_message ON email_sends (message_id);
