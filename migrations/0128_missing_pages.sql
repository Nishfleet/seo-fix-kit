CREATE TABLE IF NOT EXISTS rum_missing (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  source TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day, path, source)
);

CREATE INDEX IF NOT EXISTS idx_rum_missing_day ON rum_missing(day);
