-- The link engine joins every link signal an account has into one ranked list
-- of sites worth asking for a link. These tables keep the signals that
-- otherwise vanish after one audit or upload.

-- Every Google results page rank tracking reads, kept per owner and site so
-- positions can be compared over time. results_json is the top 10 as
-- [[position, url], ...]; ai_sources_json lists the domains a Google AI
-- Overview cited, or is NULL when no AI Overview data was read.
CREATE TABLE IF NOT EXISTS serp_snapshots (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  keyword TEXT NOT NULL,
  market TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  url TEXT NOT NULL DEFAULT '',
  results_json TEXT NOT NULL DEFAULT '[]',
  ai_sources_json TEXT,
  PRIMARY KEY (owner_email, site_domain, keyword, market, checked_at)
);

CREATE INDEX IF NOT EXISTS idx_serp_snapshots_site
  ON serp_snapshots(owner_email, site_domain, checked_at);

-- Link outreach per prospect site: who was asked, who answered, who linked.
CREATE TABLE IF NOT EXISTS outreach_prospects (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  prospect_domain TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('contacted', 'replied', 'won', 'lost', 'skipped')),
  note TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  contacted_at TEXT,
  replied_at TEXT,
  won_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain, prospect_domain)
);

-- What the latest uploaded server log showed, per site: which sites send
-- visits (live links), which AI engines send readers and which pages AI
-- crawlers read. Counts only; the log itself is never stored.
CREATE TABLE IF NOT EXISTS log_signals (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  log_from TEXT NOT NULL DEFAULT '',
  log_to TEXT NOT NULL DEFAULT '',
  signals_json TEXT NOT NULL,
  analyzed_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain)
);
