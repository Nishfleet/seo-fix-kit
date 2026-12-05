-- Owner-defined URL segments per site (blog, products, /docs/). Reports score and count
-- issues per segment and compare each segment with the previous report of the site.
CREATE TABLE IF NOT EXISTS site_segments (
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  segments_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_host)
);
