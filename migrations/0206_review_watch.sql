CREATE TABLE IF NOT EXISTS review_watch (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'alerts',
  seen_json TEXT NOT NULL DEFAULT '[]',
  checked_at TEXT NOT NULL DEFAULT '',
  auto_day TEXT NOT NULL DEFAULT '',
  auto_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site)
);

CREATE TABLE IF NOT EXISTS review_auto_replies (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  review_id TEXT NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0,
  reviewer TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  posted_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, review_id)
);
