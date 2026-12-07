ALTER TABLE review_watch ADD COLUMN due_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS review_watch_due ON review_watch (mode, due_at);
