CREATE TABLE IF NOT EXISTS ads_changes (
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  resource_name TEXT,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, customer_id, campaign_id, change_id)
);
CREATE INDEX IF NOT EXISTS ads_changes_report ON ads_changes (owner_email, report_id);
