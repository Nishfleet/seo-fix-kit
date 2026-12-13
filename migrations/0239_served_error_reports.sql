-- An audit whose start page was an error page (a CDN error, a bot check, a parked domain, a default server page)
-- keeps score 0 so charts have a number, but it is not a score of the site. The column holds the failure code, so
-- "previous report", trend, badge and benchmark lookups can skip these rows; it is NULL for a scored report.
ALTER TABLE audit_reports ADD COLUMN served_error TEXT;
ALTER TABLE score_history ADD COLUMN served_error TEXT;
