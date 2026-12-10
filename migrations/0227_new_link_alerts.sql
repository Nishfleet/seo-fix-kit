-- New-link alerts mirror lost_link_alerts: alerted = -1 marks links already new on a site's first check (never
-- alerted), 0 marks links held back by the weekly cap, 1 marks links already alerted. A row with an empty
-- source_url marks that the site's first check has run.
ALTER TABLE email_preferences ADD COLUMN new_link_emails TEXT NOT NULL DEFAULT 'on';
ALTER TABLE email_preferences ADD COLUMN new_link_scope TEXT NOT NULL DEFAULT 'strong';

CREATE TABLE IF NOT EXISTS new_link_alerts (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  source_url TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  alerted INTEGER NOT NULL DEFAULT 0,
  alerted_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, source_url)
);
CREATE INDEX IF NOT EXISTS new_link_alerts_recent ON new_link_alerts (owner_email, site, alerted, created_at);
