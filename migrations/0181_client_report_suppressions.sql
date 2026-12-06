CREATE TABLE IF NOT EXISTS client_report_suppressions (
  owner_email TEXT NOT NULL,
  email TEXT NOT NULL,
  host TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, email)
);

CREATE TABLE IF NOT EXISTS client_report_tokens (
  token TEXT PRIMARY KEY,
  schedule_id TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_client_report_tokens_schedule ON client_report_tokens(schedule_id);

INSERT OR IGNORE INTO client_report_tokens (token, schedule_id, owner_email, email, created_at)
SELECT json_extract(e.value, '$.token'), s.id, s.owner_email, json_extract(e.value, '$.email'), s.updated_at
FROM audit_schedules s, json_each(s.client_emails_json) e
WHERE json_extract(e.value, '$.token') IS NOT NULL AND json_extract(e.value, '$.email') IS NOT NULL;
