-- Coding agent tracking per AI visibility site: mode (auto, on, off), the questions asked as a coding agent, whether
-- the site looks like a developer tool, and the last readiness checklist.
ALTER TABLE ai_visibility_sites ADD COLUMN coding_agent_json TEXT;
