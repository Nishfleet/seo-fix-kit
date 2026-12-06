CREATE TABLE IF NOT EXISTS rank_device_sites (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  devices TEXT NOT NULL DEFAULT 'desktop',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain)
);
