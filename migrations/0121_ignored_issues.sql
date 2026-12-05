CREATE TABLE IF NOT EXISTS ignored_issues (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  pattern TEXT NOT NULL,
  page_url TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by_email TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host, pattern, page_url)
);
