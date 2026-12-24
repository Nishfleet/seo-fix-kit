CREATE TABLE IF NOT EXISTS report_grants (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  target_host TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  previous_expires_at TEXT,
  revoked_by TEXT,
  revoked_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS report_grants_one_active
  ON report_grants (owner_email, report_id) WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS report_grants_by_time ON report_grants (granted_at);
