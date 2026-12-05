-- Agencies send each scheduled report to their client. Each entry is
-- {"email","token"}; the token powers the client's own unsubscribe link.
ALTER TABLE audit_schedules ADD COLUMN client_emails_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE audit_schedules ADD COLUMN client_name TEXT NOT NULL DEFAULT '';
