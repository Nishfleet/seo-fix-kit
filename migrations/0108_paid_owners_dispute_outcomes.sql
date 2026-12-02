-- A dispute that is cancelled or expires leaves the money with us, the same as
-- one we win, so the buyer keeps the paid features. 0099 only let '%won%'
-- through, which locked out buyers whose dispute was cancelled or expired.
-- Mirrors MONEY_KEPT_SQL in worker/lib/paid-features.js.
-- https://www.sqlite.org/lang_dropview.html
DROP VIEW IF EXISTS paid_owners;
CREATE VIEW paid_owners AS
SELECT owner_email
FROM fix_requests
WHERE is_test = 0
  AND status IN ('paid', 'in_progress', 'delivered')
  AND refunded_at IS NULL
  AND (dispute_event IS NULL OR dispute_event = '' OR dispute_event IN ('dispute.won', 'dispute.cancelled', 'dispute.expired'))
UNION
SELECT owner_email
FROM offer_entitlements
WHERE offer_key = 'agency_workspace'
  AND status = 'active'
  AND revoked_at IS NULL;
