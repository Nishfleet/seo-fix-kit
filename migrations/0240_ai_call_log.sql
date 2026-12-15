-- One row per AI provider call: when it ran, which feature asked, which provider and model answered, the tokens it
-- used and what it cost. vendor_spend keeps one running total per provider and feature per day, which can say a day
-- went over budget but not when, on which model or in how many calls; this table answers those. Rows go after 90 days.
CREATE TABLE IF NOT EXISTS ai_call_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  day TEXT NOT NULL,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  status INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  searches INTEGER NOT NULL DEFAULT 0,
  reserved_usd REAL NOT NULL DEFAULT 0,
  usd REAL NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ai_call_log_day ON ai_call_log (day, feature, provider, model);
CREATE INDEX IF NOT EXISTS ai_call_log_at ON ai_call_log (at);
