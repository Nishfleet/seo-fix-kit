-- The status page and the queue's stale-job sweeps filter audit_jobs by status
-- and one timestamp, without an owner. These indexes keep them from scanning
-- every job as the table grows.
CREATE INDEX IF NOT EXISTS idx_audit_jobs_status_completed ON audit_jobs(status, completed_at);
CREATE INDEX IF NOT EXISTS idx_audit_jobs_status_updated ON audit_jobs(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_audit_jobs_status_started ON audit_jobs(status, started_at);
CREATE INDEX IF NOT EXISTS idx_audit_jobs_status_created ON audit_jobs(status, created_at);
