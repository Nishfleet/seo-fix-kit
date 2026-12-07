CREATE TABLE IF NOT EXISTS rank_keywords (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  keyword TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  added_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain, keyword)
);
