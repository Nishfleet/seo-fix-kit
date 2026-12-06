CREATE TABLE IF NOT EXISTS golden_page_baselines (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  page_key TEXT NOT NULL,
  page_url TEXT NOT NULL,
  report_id TEXT NOT NULL,
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL,
  impressions INTEGER NOT NULL,
  clicks INTEGER NOT NULL,
  position REAL NOT NULL,
  expected_ctr REAL NOT NULL,
  queries_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_host, page_key)
);
