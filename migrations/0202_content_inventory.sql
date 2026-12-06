CREATE TABLE IF NOT EXISTS content_inventory_sites (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  gsc_site_url TEXT NOT NULL DEFAULT '',
  month TEXT NOT NULL,
  seeded_at TEXT NOT NULL,
  alerted_at TEXT,
  PRIMARY KEY (owner_email, site_host)
);

CREATE TABLE IF NOT EXISTS content_inventory_pages (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  month TEXT NOT NULL,
  url TEXT NOT NULL,
  query TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  position REAL,
  score INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT NOT NULL DEFAULT '',
  checked_at TEXT,
  PRIMARY KEY (owner_email, site_host, month, url)
);

CREATE INDEX IF NOT EXISTS content_inventory_pending ON content_inventory_pages (status, month);
