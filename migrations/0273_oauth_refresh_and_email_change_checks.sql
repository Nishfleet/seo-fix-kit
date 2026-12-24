ALTER TABLE api_tokens ADD COLUMN oauth_client_id TEXT;
ALTER TABLE api_tokens ADD COLUMN refresh_hash TEXT;
ALTER TABLE api_tokens ADD COLUMN refresh_prev_hash TEXT;
ALTER TABLE api_tokens ADD COLUMN refresh_expires_at TEXT;

CREATE INDEX IF NOT EXISTS idx_api_tokens_refresh_hash ON api_tokens(refresh_hash);
CREATE INDEX IF NOT EXISTS idx_api_tokens_refresh_prev_hash ON api_tokens(refresh_prev_hash);

UPDATE api_tokens SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+90 days')
  WHERE expires_at IS NULL AND status = 'active'
    AND (scopes_json LIKE '%"mcp:oauth"%' OR scopes_json = '["extension"]');

CREATE TABLE IF NOT EXISTS email_change_codes (
  id TEXT PRIMARY KEY,
  user_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  session_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_email_change_codes_user ON email_change_codes(user_email, created_at);

ALTER TABLE email_change_requests ADD COLUMN cancel_hash TEXT;
ALTER TABLE email_change_requests ADD COLUMN cancel_expires_at TEXT;
ALTER TABLE email_change_requests ADD COLUMN cancelled_at TEXT;

CREATE INDEX IF NOT EXISTS idx_email_change_requests_cancel ON email_change_requests(cancel_hash);
