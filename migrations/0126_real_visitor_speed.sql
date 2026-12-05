CREATE TABLE IF NOT EXISTS rum_keys (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host)
);

CREATE TABLE IF NOT EXISTS rum_days (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day)
);

CREATE TABLE IF NOT EXISTS rum_buckets (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  device TEXT NOT NULL,
  metric TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, target_host, day, device, metric, bucket)
);

CREATE TABLE IF NOT EXISTS rum_pages (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  device TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  lcp_poor INTEGER NOT NULL DEFAULT 0,
  inp_poor INTEGER NOT NULL DEFAULT 0,
  cls_poor INTEGER NOT NULL DEFAULT 0,
  lcp_element TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (owner_email, target_host, day, path, device)
);

CREATE INDEX IF NOT EXISTS idx_rum_days_day ON rum_days(day);
CREATE INDEX IF NOT EXISTS idx_rum_buckets_day ON rum_buckets(day);
CREATE INDEX IF NOT EXISTS idx_rum_pages_day ON rum_pages(day);
