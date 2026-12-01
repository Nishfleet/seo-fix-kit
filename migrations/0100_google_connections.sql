-- Google Search Console and GA4 connections (read-only scopes).
-- The refresh token is AES-GCM sealed in the Worker with GOOGLE_TOKEN_KEY and
-- bound to owner_email as associated data, so a copied row cannot be opened
-- under another owner. Access tokens are never stored.
CREATE TABLE IF NOT EXISTS google_connections (
  owner_email TEXT PRIMARY KEY,
  google_email TEXT NOT NULL DEFAULT '',
  scopes TEXT NOT NULL DEFAULT '',
  refresh_token_enc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_reconnect')),
  last_error TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Which Search Console property and GA4 property feed audits of each site.
-- auto = 1 rows were matched by host and are replaced when the owner picks.
CREATE TABLE IF NOT EXISTS google_site_links (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  gsc_site_url TEXT NOT NULL DEFAULT '',
  ga4_property_id TEXT NOT NULL DEFAULT '',
  ga4_property_name TEXT NOT NULL DEFAULT '',
  auto INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host)
);
