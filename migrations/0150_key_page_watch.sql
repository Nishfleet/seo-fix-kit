ALTER TABLE audit_schedules ADD COLUMN key_pages_checked_at TEXT;
ALTER TABLE audit_schedules ADD COLUMN key_pages_json TEXT;
ALTER TABLE audit_schedules ADD COLUMN key_pages_change_at TEXT;
ALTER TABLE audit_schedules ADD COLUMN key_pages_change_json TEXT;
CREATE INDEX IF NOT EXISTS idx_audit_schedules_key_pages ON audit_schedules(status, key_pages_checked_at);
