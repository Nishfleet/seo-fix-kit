CREATE TABLE IF NOT EXISTS heard_about (
  owner_email TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  other_text TEXT NOT NULL DEFAULT '',
  asked_on TEXT NOT NULL DEFAULT 'signup',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
