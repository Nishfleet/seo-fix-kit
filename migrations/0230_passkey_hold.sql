-- A passkey a teammate adds from an email-link session is held: until held_until passes or a workspace owner who
-- requires passkeys approves it, it doesn't open those workspaces. passkey_id records which passkey started a
-- session, so removing the passkey ends its sessions.
ALTER TABLE passkeys ADD COLUMN held_until TEXT;
ALTER TABLE beta_sessions ADD COLUMN passkey_id TEXT;
