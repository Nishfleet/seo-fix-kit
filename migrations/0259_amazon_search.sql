-- Amazon search tracking per site: the keywords, the store's ASINs and brand names to look for, and when the next
-- weekly check is due. Each check keeps the store's best organic and sponsored spots and the brands on page 1.
CREATE TABLE IF NOT EXISTS amazon_search_tracking (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  report_id TEXT NOT NULL DEFAULT '',
  marketplace TEXT NOT NULL DEFAULT 'US',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  asins_json TEXT NOT NULL DEFAULT '[]',
  brands_json TEXT NOT NULL DEFAULT '[]',
  weekly INTEGER NOT NULL DEFAULT 1,
  due_at TEXT,
  checked_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site)
);

CREATE INDEX IF NOT EXISTS idx_amazon_search_tracking_due ON amazon_search_tracking (weekly, due_at);

CREATE TABLE IF NOT EXISTS amazon_search_checks (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  keyword TEXT NOT NULL,
  marketplace TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  organic_rank INTEGER,
  sponsored_rank INTEGER,
  result_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_amazon_search_checks_site ON amazon_search_checks (owner_email, site, keyword, checked_at);
