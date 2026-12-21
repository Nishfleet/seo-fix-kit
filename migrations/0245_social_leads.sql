CREATE TABLE IF NOT EXISTS social_lead_settings (
  owner_email TEXT NOT NULL,
  mode TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  keywords_json TEXT NOT NULL DEFAULT '[]',
  subreddits_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  brand TEXT NOT NULL DEFAULT '',
  site_url TEXT NOT NULL DEFAULT '',
  last_scan_at TEXT,
  last_scan_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, mode)
);

CREATE INDEX IF NOT EXISTS idx_social_lead_settings_due ON social_lead_settings (enabled, last_scan_at);

CREATE TABLE IF NOT EXISTS social_leads (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  mode TEXT NOT NULL,
  source TEXT NOT NULL,
  post_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  community TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  keyword TEXT NOT NULL DEFAULT '',
  intent INTEGER NOT NULL DEFAULT 0,
  intent_reasons_json TEXT NOT NULL DEFAULT '[]',
  site_url TEXT NOT NULL DEFAULT '',
  audit_status TEXT NOT NULL DEFAULT 'none',
  findings_json TEXT NOT NULL DEFAULT '[]',
  draft_status TEXT NOT NULL DEFAULT 'pending',
  draft TEXT NOT NULL DEFAULT '',
  checks_json TEXT NOT NULL DEFAULT '[]',
  warnings_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new',
  found_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_email, mode, source, post_id)
);

CREATE INDEX IF NOT EXISTS idx_social_leads_owner ON social_leads (owner_email, mode, status, found_at);
CREATE INDEX IF NOT EXISTS idx_social_leads_pending ON social_leads (draft_status, updated_at);

CREATE TABLE IF NOT EXISTS social_lead_seen (
  owner_email TEXT NOT NULL,
  mode TEXT NOT NULL,
  source TEXT NOT NULL,
  post_id TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, mode, source, post_id)
);

CREATE INDEX IF NOT EXISTS idx_social_lead_seen_at ON social_lead_seen (seen_at);

CREATE TABLE IF NOT EXISTS social_lead_usage (
  day TEXT NOT NULL,
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, scope, kind)
);
