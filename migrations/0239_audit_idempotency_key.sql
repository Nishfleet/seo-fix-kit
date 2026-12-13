-- An API or MCP retry with the same Idempotency-Key gets the audit it already started.
ALTER TABLE audit_jobs ADD COLUMN idempotency_key TEXT;
CREATE INDEX IF NOT EXISTS idx_audit_jobs_idempotency ON audit_jobs(owner_email, idempotency_key);
