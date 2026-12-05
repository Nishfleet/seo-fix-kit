-- Issues found so far on a running audit, so the waiting screen shows results
-- before the whole crawl finishes.
ALTER TABLE audit_jobs ADD COLUMN progress_critical INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_jobs ADD COLUMN progress_warnings INTEGER NOT NULL DEFAULT 0;
