CREATE TABLE IF NOT EXISTS team_member_hosts (
  owner_email TEXT NOT NULL,
  member_email TEXT NOT NULL,
  host TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, member_email, host)
);

ALTER TABLE issue_collaboration ADD COLUMN due_on TEXT;
ALTER TABLE issue_collaboration ADD COLUMN issue_title TEXT;
ALTER TABLE issue_collaboration ADD COLUMN page_label TEXT;

CREATE INDEX IF NOT EXISTS idx_issue_collaboration_due
  ON issue_collaboration(due_on, status);
