-- Link outreach sent from the customer's own mailbox (Gmail or Outlook).
-- One mailbox per account; the refresh token is sealed with GOOGLE_TOKEN_KEY.
-- can_read is 1 when the mailbox lets us see reply senders (Outlook always;
-- Gmail only with the restricted gmail.metadata scope).
CREATE TABLE IF NOT EXISTS mail_connections (
  owner_email TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft')),
  mail_email TEXT NOT NULL DEFAULT '',
  can_read INTEGER NOT NULL DEFAULT 0,
  refresh_token_enc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT
);

-- Every outreach email: the first one (step 0) and scheduled follow-ups.
-- Follow-ups stay 'scheduled' until send_at, and are cancelled when the
-- prospect replies or the owner closes the prospect.
CREATE TABLE IF NOT EXISTS outreach_messages (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  prospect_domain TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL,
  provider_message_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'sent', 'failed', 'cancelled')),
  send_at TEXT NOT NULL,
  sent_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outreach_messages_due ON outreach_messages(status, send_at);
CREATE INDEX IF NOT EXISTS idx_outreach_messages_prospect
  ON outreach_messages(owner_email, site_domain, prospect_domain, step);

-- Saved templates per account, on top of the built-in ones.
CREATE TABLE IF NOT EXISTS outreach_templates (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outreach_templates_owner ON outreach_templates(owner_email);

ALTER TABLE outreach_prospects ADD COLUMN contact_email TEXT NOT NULL DEFAULT '';
