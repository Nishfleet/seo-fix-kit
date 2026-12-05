-- The Chrome extension signs in through the same OAuth flow as MCP clients, with scope=extension.
-- The code remembers the scope so the token it becomes only reaches /api/extension/*.
ALTER TABLE oauth_codes ADD COLUMN scope TEXT;
