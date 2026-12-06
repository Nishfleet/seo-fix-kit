-- Indexes for queries that run on every page load or per row in cron jobs.
-- paid_owners filters fix_requests by owner, then is_test and status.
-- Owner report lists sort by created_at, so the composite indexes avoid a temp sort;
-- they cover owner_email-only lookups too, so the single-column index goes.
-- PRAGMA optimize gives the planner statistics: https://developers.cloudflare.com/d1/best-practices/use-indexes/
CREATE INDEX IF NOT EXISTS idx_fix_requests_owner_test_status ON fix_requests(owner_email, is_test, status);
CREATE INDEX IF NOT EXISTS idx_audit_reports_owner_created ON audit_reports(owner_email, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_reports_owner_host_created ON audit_reports(owner_email, target_host, created_at);
DROP INDEX IF EXISTS idx_audit_reports_owner_email;
CREATE INDEX IF NOT EXISTS idx_api_webhook_events_created ON api_webhook_events(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_visibility_samples_created ON ai_visibility_samples(created_at);
CREATE INDEX IF NOT EXISTS idx_team_members_member ON team_members(member_email, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_ai_visibility_runs_owner_started ON ai_visibility_runs(owner_email, started_at);
CREATE INDEX IF NOT EXISTS idx_offer_entitlement_events_event_created ON offer_entitlement_events(event, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_jobs_owner_updated ON audit_jobs(owner_email, updated_at);
PRAGMA optimize;
