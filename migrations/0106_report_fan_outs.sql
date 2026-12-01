-- AI fan-out searches for a saved report (paid owners only). One row per report:
-- the engine's follow-up searches per page and how well each page answers them.
-- created_at doubles as the claim, so a report is generated at most once a week
-- and two clicks never pay for the same answers twice.
CREATE TABLE IF NOT EXISTS report_fan_outs (
  report_id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  result_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_report_fan_outs_owner ON report_fan_outs(owner_email);
