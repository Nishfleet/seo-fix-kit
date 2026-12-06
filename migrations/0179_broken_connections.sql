CREATE TABLE IF NOT EXISTS broken_connections (
  owner_email TEXT NOT NULL,
  service TEXT NOT NULL,
  ref TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  broken_at TEXT NOT NULL,
  alerted_at TEXT,
  PRIMARY KEY (owner_email, service, ref)
);

CREATE INDEX IF NOT EXISTS broken_connections_pending ON broken_connections (alerted_at);

ALTER TABLE ghl_connections ADD COLUMN installed_at TEXT;

CREATE TABLE IF NOT EXISTS ghl_webhook_events (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL
);
