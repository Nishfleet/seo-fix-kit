-- Ignore rules match on the finding's rule id (shared/rule-ids.js), not its title, so rewording a check keeps every
-- ignored issue. Existing rows get their id the first time they are read (worker/lib/ignored-issues.js), because
-- the title-to-id lookup lives in code; until then they still match through their title pattern.
ALTER TABLE ignored_issues ADD COLUMN rule_id TEXT NOT NULL DEFAULT '';

