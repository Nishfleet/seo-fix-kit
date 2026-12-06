CREATE TABLE IF NOT EXISTS meta_template_sets (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  report_id TEXT NOT NULL,
  templates_json TEXT NOT NULL DEFAULT '[]',
  shop TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  auto_apply INTEGER NOT NULL DEFAULT 0,
  connection_id TEXT NOT NULL DEFAULT '',
  last_auto_run_at TEXT,
  last_auto_result_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_host)
);

CREATE INDEX IF NOT EXISTS idx_meta_template_sets_auto ON meta_template_sets (auto_apply, last_auto_run_at);
