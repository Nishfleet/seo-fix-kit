CREATE TABLE IF NOT EXISTS gbp_posts (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  summary TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT '',
  action_url TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  publish_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  google_name TEXT NOT NULL DEFAULT '',
  google_url TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS gbp_posts_due ON gbp_posts (status, publish_at);
CREATE INDEX IF NOT EXISTS gbp_posts_site ON gbp_posts (owner_email, site, publish_at);
