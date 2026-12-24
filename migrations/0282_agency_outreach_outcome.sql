-- What came of a logged agency message: whether the agency passed, why, and what they use instead.
ALTER TABLE agency_outreach ADD COLUMN outcome TEXT NOT NULL DEFAULT '';
ALTER TABLE agency_outreach ADD COLUMN pass_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE agency_outreach ADD COLUMN uses_instead TEXT NOT NULL DEFAULT '';
ALTER TABLE agency_outreach ADD COLUMN outcome_at TEXT;
