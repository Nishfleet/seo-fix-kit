CREATE TABLE IF NOT EXISTS payment_reconcile_checks (
  fix_request_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL DEFAULT '',
  payment_id TEXT NOT NULL DEFAULT '',
  checks INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL,
  next_check_at TEXT NOT NULL,
  unlocked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_payment_reconcile_checks_next ON payment_reconcile_checks (next_check_at);

CREATE INDEX IF NOT EXISTS idx_payment_reconcile_checks_unlocked ON payment_reconcile_checks (unlocked_at);

CREATE TABLE IF NOT EXISTS dodo_webhook_rejections (
  hour TEXT NOT NULL,
  reason TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  last_webhook_id TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (hour, reason)
);

CREATE INDEX IF NOT EXISTS idx_dodo_webhook_rejections_last_at ON dodo_webhook_rejections (last_at);
