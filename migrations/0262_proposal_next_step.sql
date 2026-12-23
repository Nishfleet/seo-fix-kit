ALTER TABLE agency_proposals ADD COLUMN next_step TEXT NOT NULL DEFAULT '';

ALTER TABLE agency_proposals ADD COLUMN next_step_on TEXT NOT NULL DEFAULT '';

ALTER TABLE agency_proposals ADD COLUMN answer TEXT NOT NULL DEFAULT '';

ALTER TABLE agency_proposals ADD COLUMN answered_at TEXT;

UPDATE agency_proposals SET next_step_on = substr(datetime(created_at, '+14 days'), 1, 10) WHERE next_step_on = '';

CREATE INDEX IF NOT EXISTS idx_agency_proposals_follow_up ON agency_proposals(owner_email, answer, next_step_on);
