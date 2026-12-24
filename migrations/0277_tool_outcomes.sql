CREATE TABLE IF NOT EXISTS tool_outcomes (
  bucket TEXT NOT NULL,
  tool TEXT NOT NULL,
  outcome TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  total_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, tool, outcome)
);
