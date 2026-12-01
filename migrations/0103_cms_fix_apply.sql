CREATE TABLE IF NOT EXISTS fix_connections (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  provider TEXT NOT NULL,
  site_host TEXT NOT NULL,
  account_label TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  credentials_sealed TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fix_connections_owner_provider_site
  ON fix_connections(owner_email, provider, site_host);

CREATE TABLE IF NOT EXISTS fix_applications (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  site_host TEXT NOT NULL,
  status TEXT NOT NULL,
  changes_json TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  verify_json TEXT,
  rerun_job_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  applied_at TEXT,
  rolled_back_at TEXT,
  verified_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_fix_applications_owner_report
  ON fix_applications(owner_email, report_id, created_at);
