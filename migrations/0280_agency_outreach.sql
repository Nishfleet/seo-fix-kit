CREATE TABLE IF NOT EXISTS agency_outreach (
  id TEXT PRIMARY KEY,
  agency_site TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  logged_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS agency_outreach_once ON agency_outreach (agency_site, channel, sent_at);

CREATE INDEX IF NOT EXISTS agency_outreach_by_time ON agency_outreach (sent_at);
