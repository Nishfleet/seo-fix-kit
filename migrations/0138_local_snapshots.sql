CREATE TABLE IF NOT EXISTS local_snapshots (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  profile_json TEXT,
  grid_json TEXT,
  PRIMARY KEY (owner_email, site, checked_at)
);
