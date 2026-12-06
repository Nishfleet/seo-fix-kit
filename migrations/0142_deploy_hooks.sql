-- Deploy-triggered audits. Each monitored site (an audit_schedules row) can
-- have one secret webhook URL, /api/hooks/deploy/<token>, that Vercel or
-- Netlify calls after a deploy. Only the token's SHA-256 is stored. The
-- optional per-vendor signing secrets are sealed with worker/lib/secret-box.js.
-- last_audit_at debounces re-audits; last_delta_json keeps what the last
-- deploy audit changed so the report can show it.
CREATE TABLE IF NOT EXISTS deploy_hooks (
  schedule_id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  vercel_secret_sealed TEXT,
  netlify_secret_sealed TEXT,
  last_deploy_at TEXT,
  last_deploy_provider TEXT,
  last_deploy_url TEXT,
  last_deploy_result TEXT,
  last_audit_at TEXT,
  last_job_id TEXT,
  last_report_id TEXT,
  last_delta_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_deploy_hooks_owner_host ON deploy_hooks(owner_email, target_host);
CREATE INDEX IF NOT EXISTS idx_deploy_hooks_job ON deploy_hooks(last_job_id);
