-- AI visibility tracking (paid plans). Each tracked site has a brand, up to
-- five competitors and up to 25 buyer prompts. A scheduled run asks every
-- configured answer engine every prompt and stores one scored sample per
-- answer; the run's summary is computed once when its last sample lands.
CREATE TABLE IF NOT EXISTS ai_visibility_sites (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  -- founder-override sites run without a paid plan, like audit_schedules.
  access_mode TEXT NOT NULL DEFAULT 'self-serve',
  target_host TEXT NOT NULL,
  brand_json TEXT NOT NULL,
  competitors_json TEXT NOT NULL DEFAULT '[]',
  prompts_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  cadence_days INTEGER NOT NULL DEFAULT 7,
  next_run_at TEXT NOT NULL,
  last_run_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_visibility_sites_owner_host
  ON ai_visibility_sites(owner_email, target_host);

CREATE INDEX IF NOT EXISTS idx_ai_visibility_sites_due
  ON ai_visibility_sites(status, next_run_at);

-- plan_json freezes the prompts and engines when the run starts, so editing a
-- site mid-run cannot shift which sample is which. cursor is the next plan
-- item to claim; claiming moves it with a compare-and-set, so two cron ticks
-- never sample the same item.
CREATE TABLE IF NOT EXISTS ai_visibility_runs (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done')),
  plan_json TEXT NOT NULL,
  total INTEGER NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 0,
  summary_json TEXT,
  started_at TEXT NOT NULL,
  claimed_at TEXT,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_visibility_runs_site
  ON ai_visibility_runs(site_id, started_at);

CREATE INDEX IF NOT EXISTS idx_ai_visibility_runs_status
  ON ai_visibility_runs(status, started_at);

CREATE TABLE IF NOT EXISTS ai_visibility_samples (
  run_id TEXT NOT NULL,
  item_index INTEGER NOT NULL,
  site_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL,
  answer_excerpt TEXT NOT NULL DEFAULT '',
  citations_json TEXT NOT NULL DEFAULT '[]',
  mentioned INTEGER NOT NULL DEFAULT 0,
  cited INTEGER NOT NULL DEFAULT 0,
  position INTEGER,
  competitors_json TEXT NOT NULL DEFAULT '[]',
  cited_hosts_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, item_index)
);

CREATE INDEX IF NOT EXISTS idx_ai_visibility_samples_site
  ON ai_visibility_samples(site_id, created_at);
