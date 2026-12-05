CREATE TABLE IF NOT EXISTS analytics_sources (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  provider TEXT NOT NULL,
  config_sealed TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host)
);
