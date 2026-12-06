-- OpenAI Ads (ChatGPT ads) connections for paid plans. The customer's own
-- Advertiser API key (scoped by OpenAI to one ad account) is AES-GCM sealed in
-- the Worker and bound to owner_email, so a copied row cannot be opened under
-- another owner. The key is never returned.
CREATE TABLE IF NOT EXISTS openai_ads_connections (
  owner_email TEXT PRIMARY KEY,
  api_key_enc TEXT NOT NULL,
  key_hint TEXT NOT NULL DEFAULT '',
  account_id TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_reconnect')),
  last_error TEXT,
  last_used_at TEXT,
  broken_alerted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
