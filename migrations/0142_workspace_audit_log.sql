-- Customer-facing audit log: what changed in a workspace, who did it and when.
-- Agency buyers expect one; kept 13 months, exported as CSV, deleted with the account.
CREATE TABLE IF NOT EXISTS workspace_audit_log (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspace_audit_log_owner ON workspace_audit_log (owner_email, created_at);
