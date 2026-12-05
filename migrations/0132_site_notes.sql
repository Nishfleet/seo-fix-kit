-- Owner notes shown as markers on a site's trend charts ("Launched the new homepage").
-- Google updates and our own events (audits, applied fixes, fix PRs, Fix Packs) are read
-- from their own tables at request time, so only the owner's own words are stored here.
CREATE TABLE IF NOT EXISTS site_notes (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site_host TEXT NOT NULL,
  day TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_notes_owner_site ON site_notes (owner_email, site_host, day);
