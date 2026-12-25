-- A recovery contact: someone the owner trusts to take over the account if the owner loses access to its email.
-- owner_email moves with an email change; the contact accepts by email before it counts.
CREATE TABLE IF NOT EXISTS account_recovery_contacts (
  owner_email TEXT PRIMARY KEY,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'invited',
  invite_hash TEXT,
  invite_expires_at TEXT,
  invited_at TEXT NOT NULL,
  accepted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_account_recovery_contacts_invite ON account_recovery_contacts(invite_hash);

-- One recovery attempt by a contact. 'asked': the contact was emailed a start link. 'waiting': started; the owner was
-- emailed and can cancel until ready_at. 'finishing': a finish is running. 'completed': the account moved to the
-- contact's email.
-- account_email is the address the account had when the attempt began, kept as history, so it is not an identity column.
CREATE TABLE IF NOT EXISTS account_recovery_requests (
  id TEXT PRIMARY KEY,
  account_email TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  cancel_hash TEXT,
  -- A later link to the same attempt: sent when the wait ends, or when the contact asks again.
  finish_hash TEXT,
  status TEXT NOT NULL DEFAULT 'asked',
  created_at TEXT NOT NULL,
  start_expires_at TEXT NOT NULL,
  started_at TEXT,
  ready_at TEXT,
  finish_expires_at TEXT,
  ready_emailed_at TEXT,
  -- The owner's second warning, two days before the wait ends, carries its own cancel link.
  owner_reminded_at TEXT,
  reminder_cancel_hash TEXT,
  cancelled_at TEXT,
  -- Set while a finish runs; a finish that died part way can be retried after ten minutes.
  finishing_at TEXT,
  -- JSON list of the Dodo subscriptions a finish set to end, so a finish that dies part way, or a cancel, can turn
  -- them back on.
  renewals_stopped TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_account_recovery_requests_token ON account_recovery_requests(token_hash);
CREATE INDEX IF NOT EXISTS idx_account_recovery_requests_finish ON account_recovery_requests(finish_hash);
CREATE INDEX IF NOT EXISTS idx_account_recovery_requests_cancel ON account_recovery_requests(cancel_hash);
CREATE INDEX IF NOT EXISTS idx_account_recovery_requests_account ON account_recovery_requests(account_email, status);
CREATE INDEX IF NOT EXISTS idx_account_recovery_requests_reminder_cancel ON account_recovery_requests(reminder_cancel_hash);
