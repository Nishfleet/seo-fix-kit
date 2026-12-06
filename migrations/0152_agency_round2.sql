ALTER TABLE score_history ADD COLUMN issue_keys_json TEXT;
ALTER TABLE score_history ADD COLUMN audit_template TEXT;
ALTER TABLE score_history ADD COLUMN platform TEXT;

CREATE INDEX IF NOT EXISTS idx_score_history_owner_host ON score_history(owner_email, target_host, created_at);
CREATE INDEX IF NOT EXISTS idx_score_history_created ON score_history(created_at);

CREATE TABLE IF NOT EXISTS peer_benchmarks (
  group_key TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  sites INTEGER NOT NULL,
  scores_json TEXT NOT NULL,
  issues_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agency_client_access (
  owner_email TEXT NOT NULL,
  host TEXT NOT NULL,
  item TEXT NOT NULL,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, host, item)
);

CREATE TABLE IF NOT EXISTS agency_intake_links (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  host TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_intake_links_owner_host
  ON agency_intake_links(owner_email, host) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS agency_intake_submissions (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  link_id TEXT NOT NULL,
  host TEXT NOT NULL,
  answers_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  dismissed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_agency_intake_submissions_owner ON agency_intake_submissions(owner_email, created_at);

CREATE TABLE IF NOT EXISTS agency_sender_settings (
  owner_email TEXT PRIMARY KEY,
  sender_name TEXT,
  reply_to TEXT,
  sender_address TEXT,
  verification_token TEXT,
  verified_at TEXT,
  last_checked_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);
