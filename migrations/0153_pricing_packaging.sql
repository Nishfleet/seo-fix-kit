CREATE TABLE IF NOT EXISTS addon_purchases (
  payment_id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  addon_key TEXT NOT NULL,
  product_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  credit_usd REAL NOT NULL DEFAULT 0,
  limit_key TEXT NOT NULL DEFAULT '',
  limit_amount INTEGER NOT NULL DEFAULT 0,
  month TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT '',
  webhook_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  refunded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_addon_purchases_owner ON addon_purchases (owner_email, month);
CREATE TABLE IF NOT EXISTS discount_requests (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'nonprofit',
  organisation TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT,
  attached_at TEXT,
  used_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_discount_requests_owner ON discount_requests (owner_email, kind);
