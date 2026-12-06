ALTER TABLE offer_entitlements ADD COLUMN trial_ends_at TEXT;

CREATE TABLE IF NOT EXISTS pro_trials (
  email_hash TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ends_at TEXT NOT NULL
);
