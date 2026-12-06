-- Monthly search volumes kept past the providers' 12-month window, so keyword trends grow longer every month.
-- These are public Google Ads and Bing aggregates for a market, not any customer's data, so they are shared.
CREATE TABLE IF NOT EXISTS keyword_volume_months (
  provider TEXT NOT NULL,
  market TEXT NOT NULL,
  keyword TEXT NOT NULL,
  month TEXT NOT NULL,
  volume INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (provider, market, keyword, month)
);
