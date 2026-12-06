ALTER TABLE email_preferences ADD COLUMN lost_link_emails TEXT NOT NULL DEFAULT 'on';

CREATE TABLE IF NOT EXISTS lost_link_alerts (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  source_url TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  alerted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, source_url)
);
CREATE INDEX IF NOT EXISTS lost_link_alerts_recent ON lost_link_alerts (owner_email, site, alerted, created_at);
