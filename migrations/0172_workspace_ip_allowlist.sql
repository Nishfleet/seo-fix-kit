-- Optional per-workspace IP allowlist. When a workspace has ranges saved, sign-in sessions and API keys for it only
-- work from those networks. No row (or an empty list) means every network is allowed.
CREATE TABLE IF NOT EXISTS workspace_ip_allowlist (
  owner_email TEXT PRIMARY KEY,
  cidrs_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);
