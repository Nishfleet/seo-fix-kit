-- Bing Webmaster Tools connections for backlink data (paid plans).
-- The customer's own API key is AES-GCM sealed in the Worker with
-- GOOGLE_TOKEN_KEY and bound to owner_email as associated data, so a copied
-- row cannot be opened under another owner. The key is never returned.
CREATE TABLE IF NOT EXISTS bing_webmaster_connections (
  owner_email TEXT PRIMARY KEY,
  api_key_enc TEXT NOT NULL,
  key_hint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_reconnect')),
  last_error TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
