CREATE TABLE IF NOT EXISTS ghl_connections (
  owner_email TEXT NOT NULL,
  location_id TEXT NOT NULL,
  company_id TEXT NOT NULL DEFAULT '',
  location_name TEXT NOT NULL DEFAULT '',
  location_website TEXT NOT NULL DEFAULT '',
  token_sealed TEXT NOT NULL,
  target_host TEXT NOT NULL DEFAULT '',
  pipeline_id TEXT NOT NULL DEFAULT '',
  stage_id TEXT NOT NULL DEFAULT '',
  widget_leads INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  last_error TEXT NOT NULL DEFAULT '',
  last_pushed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, location_id)
);

CREATE INDEX IF NOT EXISTS ghl_connections_location ON ghl_connections (location_id);
CREATE INDEX IF NOT EXISTS ghl_connections_company ON ghl_connections (company_id);
CREATE INDEX IF NOT EXISTS ghl_connections_host ON ghl_connections (owner_email, target_host);
