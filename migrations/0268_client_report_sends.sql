-- One row per client email of a scheduled report, so each client gets a
-- report once however many sends overlap, and a failed send is retried.
--
-- Claimed, sent and confirmed through worker/lib/email-claims.js, with the
-- same columns and statuses as lifecycle_emails (0269): 'sending' (claimed;
-- the claim holds until lease_until), 'sent' (the provider accepted it),
-- 'retry' (a retryable failure; claimable again from next_attempt_at),
-- 'failed' (a permanent failure, or out of attempts) or 'skipped' (the
-- recipient or schedule is gone, so a retry was dropped).
-- sent_at is when the row was last claimed or settled; a resend by hand of
-- a 'sent' row waits until it is ten minutes old.
-- share_id is the report link the client was sent, reused by later sends of
-- the same report.
CREATE TABLE IF NOT EXISTS client_report_sends (
  schedule_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  email TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  share_id TEXT,
  sent_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending',
  attempts INTEGER NOT NULL DEFAULT 1,
  claim_id TEXT,
  lease_until TEXT,
  next_attempt_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT,
  PRIMARY KEY (schedule_id, report_id, email)
);

CREATE INDEX IF NOT EXISTS idx_client_report_sends_owner ON client_report_sends(owner_email);
CREATE INDEX IF NOT EXISTS idx_client_report_sends_due ON client_report_sends(status, next_attempt_at);
