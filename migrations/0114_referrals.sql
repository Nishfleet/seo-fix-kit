CREATE TABLE IF NOT EXISTS referral_codes (
  owner_email TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS referral_discounts (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('welcome', 'reward')),
  dodo_code TEXT NOT NULL,
  referrer_email TEXT NOT NULL,
  referred_email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attached_at TEXT,
  used_at TEXT,
  UNIQUE (kind, referrer_email, referred_email)
);

CREATE INDEX IF NOT EXISTS idx_referral_discounts_owner ON referral_discounts (owner_email, used_at);
