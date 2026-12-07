CREATE TABLE IF NOT EXISTS outreach_do_not_contact (
  owner_email TEXT NOT NULL,
  entry TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('email', 'domain')),
  reason TEXT NOT NULL CHECK (reason IN ('opted_out', 'refused', 'manual', 'imported')),
  source_site TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, entry)
);
