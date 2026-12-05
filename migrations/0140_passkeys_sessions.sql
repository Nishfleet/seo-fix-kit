-- Passkeys (WebAuthn) as a second way to sign in beside the email link.
-- public_key is the credential's SubjectPublicKeyInfo (DER, base64url) and
-- algorithm its COSE id (-7 ES256, -257 RS256). sign_count detects cloned keys.
CREATE TABLE IF NOT EXISTS passkeys (
  credential_id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  public_key TEXT NOT NULL,
  algorithm INTEGER NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_passkeys_owner_email ON passkeys (owner_email);

-- One-time WebAuthn challenges, valid for five minutes. owner_email is empty
-- for sign-in challenges, which are issued before we know who is signing in.
CREATE TABLE IF NOT EXISTS passkey_challenges (
  challenge TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_passkey_challenges_expires_at ON passkey_challenges (expires_at);

-- Country (from Cloudflare) and how the session started, for the Active sessions list.
ALTER TABLE beta_sessions ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE beta_sessions ADD COLUMN sign_in_method TEXT NOT NULL DEFAULT '';
