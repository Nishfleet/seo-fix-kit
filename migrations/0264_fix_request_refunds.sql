CREATE TABLE IF NOT EXISTS fix_request_refunds (
  refund_key TEXT PRIMARY KEY,
  fix_request_id TEXT NOT NULL,
  payment_id TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT,
  webhook_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fix_request_refunds_request
  ON fix_request_refunds (fix_request_id, created_at);
