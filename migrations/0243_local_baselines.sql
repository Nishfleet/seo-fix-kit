-- One saved local baseline per site: profile calls and clicks, Search Console clicks, the map grid and AI answers,
-- frozen on the day the owner saved it so week 12 can compare against it.
CREATE TABLE IF NOT EXISTS local_baselines (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  report_id TEXT NOT NULL DEFAULT '',
  baseline_json TEXT NOT NULL,
  PRIMARY KEY (owner_email, site)
);
