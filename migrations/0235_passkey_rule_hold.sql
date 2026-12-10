-- require_passkey_since is when an owner last turned on "Require a passkey for teammates". Weak passkeys added before
-- then wait for the owner's approval until rule_hold_until (24 hours later).
ALTER TABLE workspace_security ADD COLUMN require_passkey_since TEXT;
ALTER TABLE workspace_security ADD COLUMN rule_hold_until TEXT;

-- Sessions labelled 'sso' before single sign-on was limited to verified company domains came from personal Google or
-- Microsoft accounts. Label them as plain Google sign-ins, and stop trusting passkeys made from them.
UPDATE beta_sessions SET sign_in_method = 'google' WHERE sign_in_method = 'sso' AND created_at < '2026-12-10T16:00:00Z'
  AND NOT EXISTS (SELECT 1 FROM sso_domains d WHERE d.verified_at IS NOT NULL AND
    d.domain = lower(substr(beta_sessions.owner_email, instr(beta_sessions.owner_email, '@') + 1)));
UPDATE passkeys SET weak_origin = 1 WHERE weak_origin = 0 AND NOT EXISTS (SELECT 1 FROM sso_domains d WHERE
  d.verified_at IS NOT NULL AND d.domain = lower(substr(passkeys.owner_email, instr(passkeys.owner_email, '@') + 1)));
