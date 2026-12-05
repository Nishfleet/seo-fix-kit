-- What Google showed around the organic results for each tracked keyword
-- (AI Overview, featured snippet, People also ask, videos, local pack, shopping,
-- the block order down the page). Read from the same results page the rank
-- check already paid for, so it adds no data spend. NULL on older rows.
ALTER TABLE serp_snapshots ADD COLUMN features_json TEXT;

CREATE INDEX IF NOT EXISTS idx_serp_snapshots_keyword
  ON serp_snapshots(keyword, market, checked_at);

-- Customer-chosen groups for tracked keywords, e.g. "pricing" or "blog".
CREATE TABLE IF NOT EXISTS serp_keyword_tags (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  keyword TEXT NOT NULL,
  tag TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain, keyword, tag)
);

-- How far a keyword may fall before an alert goes out, per site.
CREATE TABLE IF NOT EXISTS rank_alert_rules (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  drop_by INTEGER NOT NULL DEFAULT 3,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain)
);

-- One score a day per market for how much Google's top 10 moved across every
-- keyword any customer tracks (0 calm, 10 fully reshuffled). Aggregate only.
CREATE TABLE IF NOT EXISTS serp_turbulence (
  day TEXT NOT NULL,
  market TEXT NOT NULL,
  score REAL,
  keywords INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (day, market)
);
