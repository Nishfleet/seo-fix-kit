CREATE TABLE IF NOT EXISTS sso_states (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  return_to TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS sso_domains (
  domain TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  require_sso INTEGER NOT NULL DEFAULT 1,
  verify_token TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sso_domains_owner ON sso_domains (owner_email);
