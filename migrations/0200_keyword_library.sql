-- Keyword facts from paid lookups a customer already paid for: public Google aggregates for a market, with no owner and
-- no site. Shared so the same question never costs twice, and the library grows with use.
CREATE TABLE IF NOT EXISTS keyword_facts (
  market TEXT NOT NULL,
  keyword TEXT NOT NULL,
  monthly INTEGER,
  cpc REAL,
  competition TEXT,
  difficulty INTEGER,
  intent TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (market, keyword)
);

CREATE INDEX IF NOT EXISTS idx_keyword_facts_updated ON keyword_facts(updated_at);

-- Opt-in pool of Search Console queries. Only owners who turn on sharing add rows; a site is stored as a SHA-256 of
-- its host and an owner as a SHA-256 of their email, so no row names a customer or a site. A query is shown to anyone
-- only once 3 different sites report it.
CREATE TABLE IF NOT EXISTS search_term_pool (
  market TEXT NOT NULL,
  keyword TEXT NOT NULL,
  host_hash TEXT NOT NULL,
  owner_hash TEXT NOT NULL,
  impressions INTEGER NOT NULL,
  clicks INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (market, keyword, host_hash)
);

CREATE INDEX IF NOT EXISTS idx_search_term_pool_owner ON search_term_pool(owner_hash);
CREATE INDEX IF NOT EXISTS idx_search_term_pool_updated ON search_term_pool(updated_at);

ALTER TABLE workspace_settings ADD COLUMN share_search_terms INTEGER NOT NULL DEFAULT 0;
