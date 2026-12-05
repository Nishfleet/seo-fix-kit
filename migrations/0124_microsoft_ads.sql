CREATE TABLE IF NOT EXISTS microsoft_ads_connections (
  owner_email TEXT PRIMARY KEY,
  microsoft_email TEXT,
  refresh_token_enc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT
);
