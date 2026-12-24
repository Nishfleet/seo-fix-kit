CREATE TABLE IF NOT EXISTS google_token_outcomes (
  day TEXT NOT NULL,
  outcome TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, outcome)
);

CREATE TABLE IF NOT EXISTS sealing_canaries (
  name TEXT PRIMARY KEY,
  sealed TEXT NOT NULL,
  created_at TEXT NOT NULL
);
