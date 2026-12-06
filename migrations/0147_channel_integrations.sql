CREATE TABLE IF NOT EXISTS vendor_connections (
  owner_email TEXT NOT NULL,
  provider TEXT NOT NULL,
  config_sealed TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, provider)
);

CREATE TABLE IF NOT EXISTS gitlab_merge_requests (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  mr_iid INTEGER NOT NULL,
  mr_url TEXT NOT NULL,
  files_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS gitlab_merge_requests_report ON gitlab_merge_requests (owner_email, report_id, created_at);
