-- Agency Workspace becomes a subscription. Its paid perks (branded reports,
-- report domains, the audit widget, downtime alerts) all read paid_owners, so
-- an owner with an active Agency Workspace entitlement joins that view next to
-- Fix Pack buyers. The Dodo subscription webhook is what sets and revokes the
-- entitlement.
-- https://www.sqlite.org/lang_dropview.html
DROP VIEW IF EXISTS paid_owners;
CREATE VIEW paid_owners AS
SELECT owner_email
FROM fix_requests
WHERE is_test = 0
  AND status IN ('paid', 'in_progress', 'delivered')
  AND refunded_at IS NULL
  AND (dispute_event IS NULL OR dispute_event LIKE '%won%')
UNION
SELECT owner_email
FROM offer_entitlements
WHERE offer_key = 'agency_workspace'
  AND status = 'active'
  AND revoked_at IS NULL;

-- The open plan checkout per owner and plan, reused instead of minting a new
-- Dodo subscription session on every click (Proof Monitoring keeps its own
-- table from 0097).
CREATE TABLE IF NOT EXISTS plan_checkout_sessions (
  owner_email TEXT NOT NULL,
  offer_key TEXT NOT NULL,
  checkout_session_id TEXT,
  checkout_url TEXT,
  checkout_created_at TEXT,
  lock_until TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, offer_key)
);
