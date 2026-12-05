CREATE TABLE IF NOT EXISTS content_policies (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  rules_text TEXT NOT NULL DEFAULT '',
  updated_by_email TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host)
);
