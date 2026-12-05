CREATE TABLE IF NOT EXISTS rum_ai_visits (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  engine TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day, path, engine)
);

CREATE INDEX IF NOT EXISTS idx_rum_ai_visits_day ON rum_ai_visits(day);
