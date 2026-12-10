-- weak_origin marks a passkey added from a session that wasn't a passkey or SSO sign-in. Older passkeys count as weak.
-- When someone joins a workspace by accepting an invite, passkey_hold_until holds their weak passkeys for that
-- workspace until its owner approves them or that time passes.
ALTER TABLE passkeys ADD COLUMN weak_origin INTEGER NOT NULL DEFAULT 1;
ALTER TABLE team_members ADD COLUMN joined_at TEXT;
ALTER TABLE team_members ADD COLUMN passkey_hold_until TEXT;
