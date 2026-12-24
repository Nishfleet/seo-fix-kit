ALTER TABLE github_repo_grants ADD COLUMN github_user_id INTEGER NOT NULL DEFAULT 0;

ALTER TABLE github_repo_grants ADD COLUMN github_login TEXT NOT NULL DEFAULT '';

ALTER TABLE github_connect_states ADD COLUMN member_email TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS github_fix_pr_claims (
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  repo_id INTEGER NOT NULL,
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, report_id, repo_id)
);
