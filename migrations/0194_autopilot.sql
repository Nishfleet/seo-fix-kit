CREATE TABLE IF NOT EXISTS autopilot_sites (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  connection_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  publish INTEGER NOT NULL DEFAULT 1,
  kinds_json TEXT NOT NULL DEFAULT '[]',
  max_changes INTEGER NOT NULL DEFAULT 20,
  paused_reason TEXT,
  last_report_at TEXT,
  last_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_host)
);

CREATE INDEX IF NOT EXISTS idx_autopilot_sites_enabled ON autopilot_sites (enabled, last_run_at);

CREATE TABLE IF NOT EXISTS autopilot_runs (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  report_id TEXT,
  application_id TEXT,
  status TEXT NOT NULL,
  applied INTEGER NOT NULL DEFAULT 0,
  kept INTEGER NOT NULL DEFAULT 0,
  rolled_back INTEGER NOT NULL DEFAULT 0,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_autopilot_runs_site ON autopilot_runs (owner_email, site_host, created_at);
