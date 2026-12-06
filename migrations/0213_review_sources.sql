CREATE TABLE IF NOT EXISTS review_sources (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('facebook', 'tripadvisor', 'trustpilot')),
  external_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  token_enc TEXT NOT NULL DEFAULT '',
  rating REAL,
  review_count INTEGER,
  seen_json TEXT NOT NULL DEFAULT '[]',
  history_json TEXT NOT NULL DEFAULT '[]',
  checked_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, source)
);

CREATE TABLE IF NOT EXISTS review_source_calls (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source)
);

CREATE TABLE IF NOT EXISTS meta_connections (
  owner_email TEXT PRIMARY KEY,
  pages_enc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
