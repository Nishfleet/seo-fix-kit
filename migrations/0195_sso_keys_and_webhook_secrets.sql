ALTER TABLE api_tokens ADD COLUMN created_via_sso INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_codes ADD COLUMN via_sso INTEGER NOT NULL DEFAULT 0;
ALTER TABLE api_webhooks ADD COLUMN secret_version INTEGER NOT NULL DEFAULT 0;
UPDATE api_tokens SET status = 'revoked', revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE status = 'active' AND (scopes_json LIKE '%"mcp:oauth"%' OR scopes_json = '["extension"]');
