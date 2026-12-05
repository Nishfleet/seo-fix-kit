CREATE TABLE IF NOT EXISTS retention_actions (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  offer_key TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  offer TEXT NOT NULL DEFAULT '',
  offer_shown TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL,
  resume_at TEXT,
  discount_code TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_retention_actions_owner ON retention_actions (owner_email, created_at);

CREATE INDEX IF NOT EXISTS idx_retention_actions_pause ON retention_actions (offer, outcome, resolved_at, resume_at);
