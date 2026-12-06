-- Lasting webhook retries: a failed or interrupted delivery is retried by the
-- cron with backoff (1m, 5m, 30m, 2h, 12h) before it is marked failed for good.
ALTER TABLE api_webhook_events ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE api_webhook_events ADD COLUMN next_attempt_at TEXT;
CREATE INDEX IF NOT EXISTS idx_api_webhook_events_retry ON api_webhook_events(status, next_attempt_at);

-- When an audit job was last put on the queue. The stale-queue sweeper only
-- re-sends a job once this is old, and a queue message whose marker no longer
-- matches is a duplicate that must not re-queue itself.
ALTER TABLE audit_jobs ADD COLUMN enqueued_at TEXT;
