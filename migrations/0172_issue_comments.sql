CREATE TABLE IF NOT EXISTS issue_comments (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  author_email TEXT NOT NULL,
  author_kind TEXT NOT NULL DEFAULT 'team',
  visibility TEXT NOT NULL DEFAULT 'team',
  body TEXT NOT NULL,
  mentions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS issue_comments_report ON issue_comments (report_id, issue_id, created_at);
