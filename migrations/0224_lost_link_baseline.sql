-- Lost-link alerts: alerted = -1 marks links that were already lost on a site's first check (never alerted),
-- 0 marks links held back by the weekly cap (sent first the next week), 1 marks links already alerted.
-- A row with an empty source_url marks that the site's first check has run, even when nothing was lost.
ALTER TABLE lost_link_alerts ADD COLUMN alerted_at TEXT;
UPDATE lost_link_alerts SET alerted = -1 WHERE alerted = 0;
UPDATE lost_link_alerts SET alerted_at = created_at WHERE alerted = 1;
