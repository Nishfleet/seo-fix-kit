ALTER TABLE audit_jobs ADD COLUMN crawl_settings_json TEXT NOT NULL DEFAULT '';
ALTER TABLE audit_jobs ADD COLUMN crawl_auth_sealed TEXT NOT NULL DEFAULT '';
