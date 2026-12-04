-- One row per "how did it go?" ask, sent once per owner after a rerun shows the
-- score rising. The answer and the owner's permission to quote it live on the
-- same row; approved_at is set by the founder before a quote is used anywhere.
CREATE TABLE IF NOT EXISTS customer_feedback (
  token TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL DEFAULT '',
  first_score INTEGER,
  latest_score INTEGER,
  asked_at TEXT NOT NULL,
  answered_at TEXT,
  recommend_score INTEGER,
  quote TEXT,
  publish_ok INTEGER NOT NULL DEFAULT 0,
  display_name TEXT,
  approved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_customer_feedback_owner ON customer_feedback (owner_email);
