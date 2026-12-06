-- Accounts a customer connects so post stack drafts can be published for them:
-- a gist-only GitHub token or a LinkedIn sign-in. The secret is sealed with
-- FIX_APPLY_ENCRYPTION_KEY. Google Docs use the existing Google connection.
CREATE TABLE IF NOT EXISTS post_publish_accounts (
  owner_email TEXT NOT NULL,
  channel TEXT NOT NULL,
  secret_enc TEXT NOT NULL,
  account_label TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, channel)
);
