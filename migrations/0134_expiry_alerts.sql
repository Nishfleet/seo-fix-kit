ALTER TABLE audit_schedules ADD COLUMN domain_expires_at TEXT;
ALTER TABLE audit_schedules ADD COLUMN cert_expires_at TEXT;
ALTER TABLE audit_schedules ADD COLUMN expiry_checked_at TEXT;
ALTER TABLE audit_schedules ADD COLUMN domain_alerted_days INTEGER;
ALTER TABLE audit_schedules ADD COLUMN cert_alerted_days INTEGER;

CREATE INDEX IF NOT EXISTS idx_audit_schedules_expiry
  ON audit_schedules(status, expiry_checked_at);

CREATE TABLE IF NOT EXISTS expiry_lookups (
  host TEXT PRIMARY KEY,
  domain TEXT NOT NULL DEFAULT '',
  domain_expires_at TEXT,
  domain_checked_at TEXT,
  cert_expires_at TEXT,
  cert_status TEXT NOT NULL DEFAULT 'unknown',
  cert_checked_at TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rdap_bootstrap (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  services_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
