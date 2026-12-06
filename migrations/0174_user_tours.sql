CREATE TABLE IF NOT EXISTS user_tours (
  user_email TEXT NOT NULL,
  tour TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'done',
  seen_at TEXT NOT NULL,
  PRIMARY KEY (user_email, tour)
);
