CREATE TABLE IF NOT EXISTS saved_views (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  created_by TEXT NOT NULL,
  scope TEXT NOT NULL,
  name TEXT NOT NULL,
  filters_json TEXT NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS saved_views_workspace ON saved_views (owner_email, scope);
