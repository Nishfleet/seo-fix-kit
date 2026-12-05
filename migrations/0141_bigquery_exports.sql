-- Scheduled BigQuery export into the customer's own Google Cloud project
-- (Pro and Agency Workspace). key_sealed is the customer's service-account
-- JSON key, sealed with worker/lib/secret-box.js; it is never returned.
-- target_host is one site, or '' for every site the owner has. cursors_json
-- keeps the last exported timestamp per table so each run sends only new rows.
CREATE TABLE IF NOT EXISTS bigquery_exports (
  owner_email TEXT PRIMARY KEY,
  access_mode TEXT NOT NULL DEFAULT 'self-serve',
  target_host TEXT NOT NULL DEFAULT '',
  key_sealed TEXT NOT NULL,
  client_email TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT 'US',
  cursors_json TEXT NOT NULL DEFAULT '{}',
  next_export_at TEXT NOT NULL,
  last_export_at TEXT,
  last_rows INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bigquery_exports_due ON bigquery_exports(next_export_at);
