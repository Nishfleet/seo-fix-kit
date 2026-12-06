-- Daily AI search numbers imported from Search Console's generative AI report (impressions, clicks) and Bing AI Performance (citations), kept past each tool's own retention.
CREATE TABLE IF NOT EXISTS gsc_ai_history (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  source TEXT NOT NULL,
  day TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  citations INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host, source, day)
);

-- The latest import per site and source: its date range and top pages, countries, devices and queries.
CREATE TABLE IF NOT EXISTS gsc_ai_imports (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  source TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host, source)
);
