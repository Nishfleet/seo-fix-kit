CREATE TABLE IF NOT EXISTS fix_apply_controls (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  controls_json TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
