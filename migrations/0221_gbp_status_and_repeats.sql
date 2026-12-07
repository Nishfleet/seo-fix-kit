CREATE TABLE IF NOT EXISTS gbp_listing_status (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  location TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  duplicate_of TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, location)
);

ALTER TABLE gbp_posts ADD COLUMN repeat TEXT NOT NULL DEFAULT '';
ALTER TABLE gbp_posts ADD COLUMN repeat_until TEXT NOT NULL DEFAULT '';
