CREATE TABLE IF NOT EXISTS crawler_beacons (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  PRIMARY KEY (owner_email, target_host)
);

CREATE TABLE IF NOT EXISTS crawler_hits (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  crawler TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day, crawler, path, status)
);

CREATE INDEX IF NOT EXISTS idx_crawler_hits_day ON crawler_hits(day);
