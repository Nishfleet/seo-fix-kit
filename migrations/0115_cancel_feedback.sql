CREATE TABLE IF NOT EXISTS cancel_feedback (
  event_id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  offer_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  answered_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cancel_feedback_answered ON cancel_feedback (answered_at);
