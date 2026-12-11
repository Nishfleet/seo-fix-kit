-- A queued audit whose browsers were busy shows "retrying" with its attempt count.
ALTER TABLE audit_jobs ADD COLUMN busy_retries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_jobs ADD COLUMN busy_since TEXT;
