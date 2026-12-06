CREATE TABLE IF NOT EXISTS gbp_edits (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  location TEXT NOT NULL,
  location_title TEXT NOT NULL DEFAULT '',
  field TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'edit',
  mask TEXT NOT NULL DEFAULT '',
  before_json TEXT NOT NULL DEFAULT '{}',
  after_json TEXT NOT NULL DEFAULT '{}',
  media_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  undone_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS gbp_edits_owner_site ON gbp_edits (owner_email, site, created_at);
