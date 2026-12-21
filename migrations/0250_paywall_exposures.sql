CREATE TABLE IF NOT EXISTS paywall_exposures (
  experiment TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  variant TEXT NOT NULL,
  surface TEXT NOT NULL DEFAULT '',
  first_exposed_at TEXT NOT NULL,
  PRIMARY KEY (experiment, owner_email)
);

CREATE INDEX IF NOT EXISTS idx_paywall_exposures_owner ON paywall_exposures (owner_email);
