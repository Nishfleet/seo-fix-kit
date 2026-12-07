CREATE TABLE IF NOT EXISTS email_change_requests (
  token_hash TEXT PRIMARY KEY,
  user_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_email_change_requests_user ON email_change_requests(user_email, created_at);

CREATE TABLE IF NOT EXISTS account_email_moves (
  old_email TEXT PRIMARY KEY,
  new_email TEXT NOT NULL,
  moved_at TEXT NOT NULL
);
