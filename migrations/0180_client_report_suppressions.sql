CREATE TABLE IF NOT EXISTS client_report_suppressions (
  owner_email TEXT NOT NULL,
  email TEXT NOT NULL,
  host TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, email)
);
