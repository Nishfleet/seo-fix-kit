-- Rules that put tracked keywords in a group automatically ("dynamic tags"): keyword contains
-- some words, matches a pattern, ranks with a page under a path, sits in a position band, or has
-- at least some monthly searches. Applied when groups are read, so they never need a backfill.
CREATE TABLE IF NOT EXISTS rank_tag_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  tag TEXT NOT NULL,
  match_type TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rank_tag_rules_site ON rank_tag_rules(owner_email, site_domain);
