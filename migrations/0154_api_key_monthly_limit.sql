-- An admin can cap how many API units (API calls and MCP tool calls) one key may use each calendar month (UTC).
-- NULL or 0 means no cap. Usage is counted in audit_usage under the bucket api-key:<id>:<YYYY-MM>.
ALTER TABLE api_tokens ADD COLUMN monthly_limit INTEGER;
