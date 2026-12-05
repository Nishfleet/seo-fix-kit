CREATE TABLE IF NOT EXISTS site_goals (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  metric TEXT NOT NULL,
  target REAL NOT NULL,
  by_date TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_host, metric)
);

CREATE TABLE IF NOT EXISTS split_tests (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  report_id TEXT NOT NULL,
  name TEXT NOT NULL,
  test_pages_json TEXT NOT NULL,
  control_pages_json TEXT NOT NULL,
  ops_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_split_tests_owner_site ON split_tests (owner_email, site_host, created_at);
