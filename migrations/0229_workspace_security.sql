-- Owner-set sign-in rules for a workspace. require_passkey = 1 means teammates can only open the workspace from a
-- session that started with a passkey or single sign-on; an email-link session falls back to their own workspace.
CREATE TABLE IF NOT EXISTS workspace_security (
  owner_email TEXT PRIMARY KEY,
  require_passkey INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);
