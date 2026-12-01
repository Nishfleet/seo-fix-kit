-- Keyword search volumes (paid plans). Provider answers are cached per market
-- for 30 days, since Bing and Google Ads publish monthly counts. Rows hold a
-- search phrase and its counts, with no owner or site, and are pruned after
-- 60 days.
CREATE TABLE IF NOT EXISTS keyword_volume_cache (
  provider TEXT NOT NULL,
  market TEXT NOT NULL,
  keyword TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (provider, market, keyword)
);

CREATE INDEX IF NOT EXISTS idx_keyword_volume_cache_fetched
  ON keyword_volume_cache(fetched_at);

-- The latest per-site Google-to-Bing log ratio, learned from that site's
-- top-3 Search Console queries. The median across sites calibrates sites in
-- the same market that have no Search Console data. Sites are stored as a
-- SHA-256 of the host, so no row names a customer or their site.
CREATE TABLE IF NOT EXISTS keyword_volume_calibration (
  market TEXT NOT NULL,
  host_hash TEXT NOT NULL,
  log_ratio REAL NOT NULL,
  samples INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (market, host_hash)
);

-- Microsoft rotates OAuth refresh tokens on every use; the newest one is kept
-- here, sealed, so the Worker secret only has to seed it once.
CREATE TABLE IF NOT EXISTS keyword_volume_tokens (
  provider TEXT PRIMARY KEY,
  sealed TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
