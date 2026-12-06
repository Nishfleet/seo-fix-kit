-- Daily checks of a site's top questions. daily_top is how many of the first
-- tracked questions are asked every day between weekly checks (0 = off), and
-- daily_next_at is when the next daily check is due. Runs record whether they
-- are a full check or a daily one.
ALTER TABLE ai_visibility_sites ADD COLUMN daily_top INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_visibility_sites ADD COLUMN daily_next_at TEXT;
ALTER TABLE ai_visibility_runs ADD COLUMN kind TEXT NOT NULL DEFAULT 'full';
CREATE INDEX IF NOT EXISTS ai_visibility_runs_site_kind ON ai_visibility_runs (site_id, kind, started_at);
