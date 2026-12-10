-- Days removed from gsc_ai_history by a retired period total or by "Clear imported data", so warehouse exports can
-- send a zero row for them instead of keeping the removed numbers.
CREATE TABLE IF NOT EXISTS gsc_ai_cleared (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  source TEXT NOT NULL,
  day TEXT NOT NULL,
  cleared_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host, source, day)
);
CREATE INDEX IF NOT EXISTS gsc_ai_cleared_owner ON gsc_ai_cleared (owner_email, cleared_at);
