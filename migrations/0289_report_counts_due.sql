-- Reports saved before the problem count was stored with them. They are marked
-- once here and counted by the scheduled job, never during a page load. New
-- reports are saved with their counts, so nothing is marked after this.
ALTER TABLE audit_reports ADD COLUMN counts_due INTEGER NOT NULL DEFAULT 0;

UPDATE audit_reports SET counts_due = 1
WHERE owner_email IS NOT NULL AND owner_email != '' AND CASE
  WHEN NOT json_valid(summary_json) THEN 1
  ELSE json_extract(summary_json, '$.home.fixNextComplete') IS NOT 1
    OR json_type(summary_json, '$.home.toFixBefore') IS NULL
END;

CREATE INDEX IF NOT EXISTS idx_audit_reports_counts_due ON audit_reports(created_at) WHERE counts_due = 1;
