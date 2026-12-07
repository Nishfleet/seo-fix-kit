CREATE TABLE IF NOT EXISTS outreach_bounces (
  owner_email TEXT NOT NULL,
  address TEXT NOT NULL,
  prospect_domain TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, address)
);
