-- Results of the 15-minute synthetic checks run from GitHub Actions
-- (.github/workflows/synthetic.yml), kept 35 days: the /check SLO reads them
-- and two failures in a row raise an urgent alert.
CREATE TABLE IF NOT EXISTS synthetic_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  check_name TEXT NOT NULL,
  ok INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_synthetic_checks_name_created ON synthetic_checks(check_name, created_at);

-- Last success and last failure of each scheduled job and of the backup
-- workflow, so a stalled job or a stale backup raises an alert.
CREATE TABLE IF NOT EXISTS ops_heartbeats (
  name TEXT PRIMARY KEY,
  last_ok_at TEXT NOT NULL DEFAULT '',
  last_error_at TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- Latest state of each upstream provider's public status feed.
CREATE TABLE IF NOT EXISTS upstream_status (
  provider TEXT PRIMARY KEY,
  indicator TEXT NOT NULL DEFAULT 'none',
  description TEXT NOT NULL DEFAULT '',
  incidents_json TEXT NOT NULL DEFAULT '[]',
  checked_at TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
