ALTER TABLE review_sources ADD COLUMN reviews_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS review_source_replies (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  source TEXT NOT NULL,
  review_id TEXT NOT NULL,
  reply TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, source, review_id)
);

CREATE TABLE IF NOT EXISTS trustpilot_connections (
  owner_email TEXT PRIMARY KEY,
  token_enc TEXT NOT NULL,
  refresh_enc TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
