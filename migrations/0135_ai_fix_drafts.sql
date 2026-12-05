CREATE TABLE IF NOT EXISTS ai_fix_drafts (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  page_url TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  before_value TEXT,
  value TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_email, report_id, page_url, kind, target)
);

CREATE INDEX IF NOT EXISTS ai_fix_drafts_report ON ai_fix_drafts (report_id, owner_email);
