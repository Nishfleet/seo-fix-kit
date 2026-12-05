CREATE TABLE IF NOT EXISTS agency_clients (
  owner_email TEXT NOT NULL,
  host TEXT NOT NULL,
  name TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, host)
);

CREATE TABLE IF NOT EXISTS agency_work_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_email TEXT NOT NULL,
  host TEXT NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agency_work_log_owner_host ON agency_work_log(owner_email, host, created_at);

CREATE TABLE IF NOT EXISTS agency_prospects (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  score INTEGER,
  critical INTEGER NOT NULL DEFAULT 0,
  warnings INTEGER NOT NULL DEFAULT 0,
  notices INTEGER NOT NULL DEFAULT 0,
  need INTEGER NOT NULL DEFAULT 0,
  top_json TEXT NOT NULL DEFAULT '[]',
  report_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agency_prospects_owner_batch ON agency_prospects(owner_email, batch_id);
CREATE INDEX IF NOT EXISTS idx_agency_prospects_owner_created ON agency_prospects(owner_email, created_at);

CREATE TABLE IF NOT EXISTS agency_proposals (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  host TEXT NOT NULL,
  client_name TEXT,
  title TEXT NOT NULL,
  items_json TEXT NOT NULL,
  price_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  billing TEXT NOT NULL DEFAULT 'once',
  booking_url TEXT,
  note TEXT,
  score INTEGER,
  projected_score INTEGER,
  first_viewed_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agency_proposals_owner ON agency_proposals(owner_email, created_at);

CREATE TABLE IF NOT EXISTS agency_portals (
  owner_email TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_portal_users (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  host TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  revoked_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_client_portal_users_owner_host_email
  ON client_portal_users(owner_email, host, email) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_client_portal_users_email ON client_portal_users(email);

CREATE TABLE IF NOT EXISTS client_portal_tokens (
  token_hash TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  email TEXT NOT NULL,
  kind TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_client_summaries (
  report_id TEXT NOT NULL,
  language TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  status TEXT NOT NULL,
  result_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (report_id, language)
);

ALTER TABLE audit_widgets ADD COLUMN areas_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE audit_jobs ADD COLUMN audit_template TEXT;
