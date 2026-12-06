-- One lease row per cron lane, so an overlapping run of the same lane skips instead of doing the work twice.
CREATE TABLE IF NOT EXISTS cron_leases (
  lane TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  until TEXT NOT NULL
);

-- Claimed before the first outreach email to a prospect is sent, so a double click can't email them twice.
CREATE TABLE IF NOT EXISTS outreach_send_claims (
  owner_email TEXT NOT NULL,
  site_domain TEXT NOT NULL,
  prospect_domain TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site_domain, prospect_domain)
);
