CREATE TABLE IF NOT EXISTS bing_search_history (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  day TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, day)
);
