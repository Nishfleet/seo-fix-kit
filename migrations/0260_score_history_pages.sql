-- How many pages each scored audit covered, so Home and Sites can tell a
-- whole-site audit from a one-page check of the same site. Rows whose full
-- report has already expired stay NULL (unknown).
ALTER TABLE score_history ADD COLUMN pages_scanned INTEGER;

UPDATE score_history SET pages_scanned = (
  SELECT json_extract(r.summary_json, '$.pagesScanned') FROM audit_reports r
  WHERE r.id = score_history.report_id AND json_valid(r.summary_json)
)
WHERE pages_scanned IS NULL;
