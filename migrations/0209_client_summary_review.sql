ALTER TABLE report_client_summaries ADD COLUMN published_at TEXT;
ALTER TABLE report_client_summaries ADD COLUMN note TEXT;
UPDATE report_client_summaries SET published_at = updated_at WHERE status = 'ready';
ALTER TABLE audit_schedules ADD COLUMN client_summary_mode TEXT NOT NULL DEFAULT 'off';
