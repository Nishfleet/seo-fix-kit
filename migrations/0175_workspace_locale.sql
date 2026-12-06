CREATE TABLE IF NOT EXISTS workspace_settings (
  owner_email TEXT PRIMARY KEY,
  time_zone TEXT,
  locale TEXT,
  language TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE agency_clients ADD COLUMN language TEXT;
ALTER TABLE agency_clients ADD COLUMN time_zone TEXT;
