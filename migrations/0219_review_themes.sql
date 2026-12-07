CREATE TABLE IF NOT EXISTS review_themes (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  result_json TEXT NOT NULL,
  PRIMARY KEY (owner_email, site, checked_at)
);
