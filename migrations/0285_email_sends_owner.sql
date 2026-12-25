ALTER TABLE email_sends ADD COLUMN owner_hash TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_email_sends_owner ON email_sends (owner_hash, created_at);

CREATE INDEX IF NOT EXISTS idx_email_sends_tag ON email_sends (tag, created_at);
