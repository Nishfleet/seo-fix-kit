-- Hosted agent desk: one per verified site, answering AI agents from the site's own pages.
CREATE TABLE IF NOT EXISTS agent_desks (
  target_host TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  index_json TEXT NOT NULL DEFAULT '{}',
  indexed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_desks_owner ON agent_desks (owner_email);

CREATE TABLE IF NOT EXISTS agent_desk_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_host TEXT NOT NULL,
  channel TEXT NOT NULL,
  agent TEXT NOT NULL,
  question TEXT NOT NULL,
  answered INTEGER NOT NULL DEFAULT 0,
  top_url TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_desk_questions_host_time ON agent_desk_questions (target_host, created_at);
