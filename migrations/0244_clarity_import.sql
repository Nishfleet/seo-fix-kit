CREATE TABLE IF NOT EXISTS clarity_connections (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  token_sealed TEXT NOT NULL,
  token_hint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_reconnect')),
  last_sync_at TEXT,
  last_attempt_at TEXT,
  last_day TEXT NOT NULL DEFAULT '',
  calls_day TEXT NOT NULL DEFAULT '',
  calls_used INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host)
);

CREATE INDEX IF NOT EXISTS idx_clarity_connections_due ON clarity_connections (status, last_sync_at);

CREATE TABLE IF NOT EXISTS clarity_pages (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  dead_click_sessions INTEGER NOT NULL DEFAULT 0,
  rage_click_sessions INTEGER NOT NULL DEFAULT 0,
  quickback_sessions INTEGER NOT NULL DEFAULT 0,
  script_error_sessions INTEGER NOT NULL DEFAULT 0,
  error_click_sessions INTEGER NOT NULL DEFAULT 0,
  excessive_scroll_sessions INTEGER NOT NULL DEFAULT 0,
  scroll_depth REAL,
  active_seconds REAL,
  PRIMARY KEY (owner_email, target_host, day, path)
);

CREATE TABLE IF NOT EXISTS clarity_channels (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  channel TEXT NOT NULL,
  source TEXT NOT NULL,
  engine TEXT NOT NULL DEFAULT '',
  sessions INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day, channel, source)
);
