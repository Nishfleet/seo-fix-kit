-- Follow-up questions AI engines suggest after an answer (Perplexity related questions, Google People also ask in AI
-- Mode results, Brave FAQ), one row per site and normalised question. engines is a comma list wrapped in commas.
CREATE TABLE IF NOT EXISTS ai_follow_up_questions (
  site_id TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  question_key TEXT NOT NULL,
  text TEXT NOT NULL,
  answers INTEGER NOT NULL DEFAULT 0,
  engines TEXT NOT NULL DEFAULT ',',
  first_prompt TEXT NOT NULL DEFAULT '',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  tracked_at TEXT,
  tracked_by TEXT,
  PRIMARY KEY (site_id, question_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_follow_up_questions_owner ON ai_follow_up_questions(owner_email);
CREATE INDEX IF NOT EXISTS idx_ai_follow_up_questions_rank ON ai_follow_up_questions(site_id, answers DESC);

ALTER TABLE ai_visibility_sites ADD COLUMN follow_up_auto INTEGER NOT NULL DEFAULT 0;
