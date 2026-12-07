-- ChatGPT and Gemini answers asked through the answer scraper's standard queue, collected on a later tick.
CREATE TABLE IF NOT EXISTS ai_answer_tasks (
  task_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  item_index INTEGER NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  posted_at TEXT NOT NULL,
  done_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_answer_tasks_status ON ai_answer_tasks(status, posted_at);
CREATE INDEX IF NOT EXISTS idx_ai_answer_tasks_run ON ai_answer_tasks(run_id, status);
