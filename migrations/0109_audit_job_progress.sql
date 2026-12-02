-- Pages checked so far on a running audit, written every few seconds by the
-- queue consumer so the waiting screen can show real progress.
ALTER TABLE audit_jobs ADD COLUMN progress_pages INTEGER NOT NULL DEFAULT 0;
