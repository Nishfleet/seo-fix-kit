CREATE TABLE IF NOT EXISTS report_translations (
  report_id TEXT NOT NULL,
  language TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  status TEXT NOT NULL,
  result_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (report_id, language)
);
