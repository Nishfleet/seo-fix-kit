CREATE TABLE IF NOT EXISTS vendor_spend (
  owner_email TEXT NOT NULL,
  month TEXT NOT NULL,
  vendor TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  usd REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, month, vendor)
);
