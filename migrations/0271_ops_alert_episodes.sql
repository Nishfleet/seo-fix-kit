-- Urgent alerts become episodes in ops_digest_runs: an `open` row while the
-- condition holds (one at most per alert_key), closed when it clears, and a
-- `resolved` row for the message sent then. attempts counts deliveries, so a
-- failed or skipped one is retried on the next cron tick, up to a limit.
-- Rows written before this (alert:<key>:<date>, the daily digest) keep
-- alert_kind '' and are left alone.
ALTER TABLE ops_digest_runs ADD COLUMN alert_key TEXT NOT NULL DEFAULT '';
ALTER TABLE ops_digest_runs ADD COLUMN alert_kind TEXT NOT NULL DEFAULT '';
ALTER TABLE ops_digest_runs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ops_digest_runs ADD COLUMN closed_at TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_digest_runs_open_alert
  ON ops_digest_runs (alert_key) WHERE alert_kind = 'open' AND closed_at = '';

CREATE INDEX IF NOT EXISTS idx_ops_digest_runs_alert_kind
  ON ops_digest_runs (alert_kind, status);
