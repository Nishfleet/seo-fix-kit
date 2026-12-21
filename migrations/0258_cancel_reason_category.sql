ALTER TABLE retention_actions ADD COLUMN reason_category TEXT NOT NULL DEFAULT '';

ALTER TABLE cancel_feedback ADD COLUMN reason_category TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_retention_actions_outcome_created ON retention_actions (outcome, created_at);
