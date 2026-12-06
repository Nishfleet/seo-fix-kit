CREATE TABLE IF NOT EXISTS agency_lead_searches (
  cache_key TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  city TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
