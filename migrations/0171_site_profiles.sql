-- Facts about a site's business that change which checks apply, such as the European Accessibility Act's
-- micro-enterprise exemption. One row per owner and site.
CREATE TABLE IF NOT EXISTS site_profiles (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  business_size TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_host)
);
