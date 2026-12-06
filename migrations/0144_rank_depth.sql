-- How deep each saved Google results check looked (10 for audit-time checks,
-- 30 for daily checks, 100 for top-100 checks), so "not found" means
-- "not in the top N" for that N.
ALTER TABLE serp_snapshots ADD COLUMN depth INTEGER NOT NULL DEFAULT 10;

-- DataForSEO standard-queue tasks (cheaper than live): posted by audits for
-- keywords outside the top 10 and by the daily check, collected by the cron.
CREATE TABLE IF NOT EXISTS rank_tasks (
  task_id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  market TEXT NOT NULL,
  keyword TEXT NOT NULL,
  depth INTEGER NOT NULL,
  kind TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  done_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_rank_tasks_status ON rank_tasks(status, posted_at);
CREATE INDEX IF NOT EXISTS idx_rank_tasks_site ON rank_tasks(owner_email, site_domain, keyword, kind, posted_at);

-- Sites whose owner turned on daily rank checks, with the keywords to check.
CREATE TABLE IF NOT EXISTS rank_daily_sites (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  market TEXT NOT NULL,
  access_mode TEXT NOT NULL DEFAULT '',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_queued_day TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain)
);
