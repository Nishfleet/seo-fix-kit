ALTER TABLE admin_sessions ADD COLUMN verified_by TEXT NOT NULL DEFAULT '';

ALTER TABLE admin_audit_log ADD COLUMN actor_verified_by TEXT NOT NULL DEFAULT '';
