-- Branded client reports, report domains and the audit widget belong to Agency Workspace.
-- Fix Packs paid before 2026-12-05 keep them for good, as the pricing page promised at the time.
DROP VIEW IF EXISTS agency_extras_owners;
CREATE VIEW agency_extras_owners AS
SELECT owner_email
FROM fix_requests
WHERE is_test = 0
  AND status IN ('paid', 'in_progress', 'delivered')
  AND COALESCE(NULLIF(paid_at, ''), created_at) < '2026-12-05T00:00:00Z'
  AND refunded_at IS NULL
  AND (dispute_event IS NULL OR dispute_event = '' OR dispute_event IN ('dispute.won', 'dispute.cancelled', 'dispute.expired'))
UNION
SELECT owner_email
FROM offer_entitlements
WHERE offer_key = 'agency_workspace'
  AND status = 'active'
  AND revoked_at IS NULL;
