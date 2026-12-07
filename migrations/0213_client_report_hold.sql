ALTER TABLE audit_schedules ADD COLUMN pending_client_report_id TEXT;
ALTER TABLE audit_schedules ADD COLUMN pending_client_since TEXT;
ALTER TABLE audit_schedules ADD COLUMN client_summary_fallback TEXT NOT NULL DEFAULT 'send';
CREATE INDEX IF NOT EXISTS idx_audit_schedules_pending_client ON audit_schedules(pending_client_since)
  WHERE pending_client_report_id IS NOT NULL;
