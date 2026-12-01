-- Fix pull requests on the owner's GitHub repositories.
-- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app

-- One-time state for the install redirect. Only the hash is kept; the browser
-- holds the value in a cookie, so a link started by someone else can't connect
-- their GitHub to this owner. Rows are single use and expire in ten minutes.
CREATE TABLE IF NOT EXISTS github_connect_states (
  state_hash TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Repos the owner proved, with their own GitHub sign-in, that they can push to.
-- No GitHub token is stored: each PR mints a token for one repo from the app key.
CREATE TABLE IF NOT EXISTS github_repo_grants (
  owner_email TEXT NOT NULL,
  repo_id INTEGER NOT NULL,
  repo_full_name TEXT NOT NULL,
  installation_id INTEGER NOT NULL,
  account_login TEXT NOT NULL DEFAULT '',
  granted_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, repo_id)
);

CREATE TABLE IF NOT EXISTS github_fix_pull_requests (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  report_id TEXT NOT NULL,
  repo_id INTEGER NOT NULL,
  repo_full_name TEXT NOT NULL,
  branch TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  pr_url TEXT NOT NULL,
  files_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_github_fix_pull_requests_report
  ON github_fix_pull_requests (owner_email, report_id, created_at);
