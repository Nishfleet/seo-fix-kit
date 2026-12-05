CREATE TABLE IF NOT EXISTS callrail_connections (
  owner_email TEXT PRIMARY KEY,
  config_sealed TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  synced_through TEXT NOT NULL DEFAULT '',
  last_sync_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS callrail_daily_calls (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  landing_path TEXT NOT NULL,
  source TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  first_time_calls INTEGER NOT NULL DEFAULT 0,
  qualified_calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day, landing_path, source)
);
