-- Post stacks: per keyword, one original post per owned channel (LinkedIn,
-- Facebook Page, Google Doc, Gist, YouTube, own subreddit, Instagram, ...)
-- pointing at the customer's page, with where each was posted, whether it is
-- live with the link, and whether it shows in saved Google results.
CREATE TABLE IF NOT EXISTS post_stacks (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  keyword TEXT NOT NULL,
  target_url TEXT NOT NULL,
  subreddit TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_post_stacks_site ON post_stacks(owner_email, site_domain, created_at);

CREATE TABLE IF NOT EXISTS post_stack_posts (
  stack_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  warnings_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'skipped')),
  post_url TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  live_status TEXT,
  live_checked_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (stack_id, channel)
);
