ALTER TABLE support_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE support_messages ADD COLUMN replied_at TEXT;
ALTER TABLE support_messages ADD COLUMN closed_at TEXT;
ALTER TABLE support_messages ADD COLUMN chat_session TEXT;
ALTER TABLE support_messages ADD COLUMN csat_token TEXT;
ALTER TABLE support_messages ADD COLUMN csat_answer TEXT;
ALTER TABLE support_messages ADD COLUMN csat_answered_at TEXT;
CREATE INDEX IF NOT EXISTS idx_support_messages_status ON support_messages (status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_support_messages_csat_token ON support_messages (csat_token);
CREATE INDEX IF NOT EXISTS idx_support_messages_chat_session ON support_messages (chat_session);

CREATE TABLE IF NOT EXISTS support_answer_views (
  session_id TEXT NOT NULL,
  answer_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (session_id, answer_id)
);
CREATE INDEX IF NOT EXISTS idx_support_answer_views_created ON support_answer_views (created_at);

CREATE TABLE IF NOT EXISTS roadmap_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  changelog_date TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  shipped_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_roadmap_items_status ON roadmap_items (status, updated_at);

CREATE TABLE IF NOT EXISTS roadmap_votes (
  item_id TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_id, owner_email)
);
CREATE INDEX IF NOT EXISTS idx_roadmap_votes_owner ON roadmap_votes (owner_email);
