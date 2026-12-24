CREATE TABLE IF NOT EXISTS google_pending_revokes (
  id TEXT PRIMARY KEY,
  token_enc TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_google_pending_revokes_due ON google_pending_revokes (next_attempt_at);
