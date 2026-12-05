-- Deeper AI visibility. Sites gain personas and places to ask as, facts the
-- owner wants answers checked against (plus facts read from the latest audit)
-- and how many times each question is asked per engine. Samples record the
-- repeat number, persona and place used, the answer's tone and an analysis
-- with objections and wrong facts. ai_visibility_samples.model now holds the
-- model the engine says answered, not just the one asked for.
ALTER TABLE ai_visibility_sites ADD COLUMN personas_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE ai_visibility_sites ADD COLUMN places_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE ai_visibility_sites ADD COLUMN facts TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_visibility_sites ADD COLUMN auto_facts TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_visibility_sites ADD COLUMN repeats INTEGER NOT NULL DEFAULT 1;

ALTER TABLE ai_visibility_samples ADD COLUMN repeat_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_visibility_samples ADD COLUMN persona TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_visibility_samples ADD COLUMN place TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_visibility_samples ADD COLUMN sentiment TEXT;
ALTER TABLE ai_visibility_samples ADD COLUMN analysis_json TEXT NOT NULL DEFAULT '{}';
