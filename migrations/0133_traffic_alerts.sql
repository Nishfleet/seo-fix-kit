CREATE TABLE IF NOT EXISTS traffic_alerts (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  target_host TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ok',
  last_day TEXT,
  checked_on TEXT,
  episode_day TEXT,
  alerted_at TEXT,
  alert_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site)
);

CREATE INDEX IF NOT EXISTS idx_traffic_alerts_checked ON traffic_alerts (checked_on);

ALTER TABLE audit_schedules ADD COLUMN uptime_last_down_at TEXT;
