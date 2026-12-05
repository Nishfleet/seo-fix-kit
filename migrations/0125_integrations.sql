CREATE TABLE IF NOT EXISTS tracker_connections (
  owner_email TEXT NOT NULL,
  provider TEXT NOT NULL,
  config_sealed TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, provider)
);

CREATE TABLE IF NOT EXISTS tracker_pushes (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  provider TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  external_key TEXT NOT NULL DEFAULT '',
  external_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host, provider, issue_key)
);

CREATE TABLE IF NOT EXISTS report_feeds (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host)
);
