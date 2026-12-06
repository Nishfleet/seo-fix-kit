ALTER TABLE mail_connections ADD COLUMN broken_alerted_at TEXT;
ALTER TABLE outreach_messages ADD COLUMN reply_checked_at TEXT;
CREATE INDEX IF NOT EXISTS idx_outreach_messages_owner_due ON outreach_messages(owner_email, status, send_at);
