CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  page_path TEXT NOT NULL DEFAULT '',
  owner_email TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_messages_created ON support_messages (created_at);
