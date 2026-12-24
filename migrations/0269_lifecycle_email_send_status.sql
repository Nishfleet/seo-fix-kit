-- Lifecycle, activation and feedback emails are claimed, sent, then
-- confirmed, instead of being recorded as sent before the send happens.
--
-- status: 'sending' (claimed; the claim holds until lease_until), 'sent'
-- (the provider accepted it), 'retry' (a retryable failure; claimable again
-- from next_attempt_at), 'failed' (a permanent failure, or out of attempts)
-- or 'skipped' (the owner's preferences or address ruled it out).
-- claim_id ties a confirm or failure to the claim that made it, so a send
-- whose lease ran out can't overwrite a newer claim.
--
-- Rows written before this migration were claimed by the old at-most-once
-- code and are taken as sent, so nothing already handled is sent again.
ALTER TABLE lifecycle_emails ADD COLUMN status TEXT NOT NULL DEFAULT 'sent';
ALTER TABLE lifecycle_emails ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lifecycle_emails ADD COLUMN claim_id TEXT;
ALTER TABLE lifecycle_emails ADD COLUMN lease_until TEXT;
ALTER TABLE lifecycle_emails ADD COLUMN next_attempt_at TEXT;
ALTER TABLE lifecycle_emails ADD COLUMN last_error TEXT;
ALTER TABLE lifecycle_emails ADD COLUMN updated_at TEXT;

CREATE INDEX IF NOT EXISTS idx_lifecycle_emails_status ON lifecycle_emails(status, updated_at);

-- The rows that hold an email's slot: everything except a failed send that
-- is waiting to be retried. The "is this email due?" selectors read this
-- view, so a retryable failure is picked up again on a later tick.
CREATE VIEW IF NOT EXISTS lifecycle_emails_held AS
  SELECT owner_email, kind, sent_at, status FROM lifecycle_emails WHERE status <> 'retry';
