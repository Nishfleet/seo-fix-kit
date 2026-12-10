-- Per-workspace decisions on a teammate's held passkey. A passkey held after an email-link sign-in opens workspace
-- owner_email only once that owner approves it (decision 'approved') or its hold ends; 'blocked' keeps it out of that
-- workspace for good. Team invites now start as status 'invited' and become 'active' when the invitee accepts.
CREATE TABLE IF NOT EXISTS passkey_approvals (
  credential_id TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  decision TEXT NOT NULL,
  decided_at TEXT NOT NULL,
  decided_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (credential_id, owner_email)
);
